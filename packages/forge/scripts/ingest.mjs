// Step 3.5: the data the user attached.
//
// Forge had no answer for an attachment. `brief` takes prompt text, `fixtures` asks
// the model to author records that are "plausible for this business", and nothing in
// between reads a file. So a run handed 归档.zip -- 49 CSVs, 209,880 bytes -- did the
// only thing available to it:
//
//   unzip -p "$archive" "$file" | head -n 5
//
// and hand-authored the rest. What shipped was exactly that split. The four employees
// in the first five rows of equipment-roster.csv were real; 王晓宁 EMP-0088 and 李明
// EMP-0042 beside them were not, the 部门 column every one of them was filed under does
// not exist in the source at all, and 「季度复盘聚餐 · 市场部 · 14 人 · ¥2,800」 was
// invented over a file whose real row reads 「2025-05-23 · 4 人 · 944.91」. The user
// read that screen and said 数据在造假. They were right, and no gate disagreed: a
// fabricated record and a real one are the same shape.
//
// The split this stage draws instead:
//
//   the model sees   column names, inferred types, fill rates, distinct counts, and
//                    at most five redacted sample rows per file -- enough to decide
//                    which column is which field
//   the model writes a mapping: column -> field. Tens of lines.
//   the compiler     reads every row and writes them into the fixture plan the server
//                    seeds from, without any of them passing through the context window
//
// The rows are never cheaper to put in context than to compile, and putting them in
// context is also the only way they come out wrong.

import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { readJson } from './read-json.mjs';
import { assetPaths } from './lib/assets.mjs';

const SUMMARY = '.manus/tabular-data-summary.json';
const MAPPING = 'industry/data-mapping.json';
const SOURCE_DIR = 'industry/offline-data/input';
const PLAN = 'industry/fixture-plan.json';
const CONTRACT = 'industry/final-app-definition.json';

async function upstream(module) {
  const { scripts } = await assetPaths();
  return import(path.join(scripts, module));
}

// A directory of files, or an archive holding one. The attachment arrives as a `.zip`
// far more often than as a folder, and a stage that only accepts a folder is a stage
// the run works around with `unzip -p | head -5` -- which is the failure this exists
// to end.
async function resolveInput(appRoot, inputPath) {
  const resolved = path.resolve(inputPath);
  const into = path.join(appRoot, SOURCE_DIR);
  await rm(into, { recursive: true, force: true });
  await mkdir(into, { recursive: true });
  // A directory is staged too, not read in place. `--apply` runs as a separate command
  // -- the model writes the mapping in between -- and reading the original path again
  // means the import silently depends on a Downloads folder still being what it was.
  // Staged, the app carries its own source and the import is reproducible from it.
  if (!/\.zip$/iu.test(resolved)) {
    const { cp } = await import('node:fs/promises');
    await cp(resolved, into, { recursive: true });
    return { root: into, extracted: false };
  }
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  // `-j` is deliberately not passed: a nested layout is information, and flattening it
  // collides `2025/expenses.csv` with `2026/expenses.csv` under one name.
  await promisify(execFile)('unzip', ['-q', '-o', resolved, '-d', into], { maxBuffer: 64 * 1024 * 1024 });
  await rm(path.join(into, '__MACOSX'), { recursive: true, force: true });
  return { root: into, extracted: true };
}

// Files the summary will not describe, named rather than skipped.
//
// `summarizeTabularInput` walks `.csv` and nothing else. A user who attaches .xlsx and
// gets a summary listing zero files has been told their data was read.
async function unreadFiles(root) {
  const found = [];
  async function visit(directory) {
    for (const entry of await readdir(directory, { withFileTypes: true }).catch(() => [])) {
      if (entry.name.startsWith('.') || entry.name === '__MACOSX') continue;
      const absolute = path.join(directory, entry.name);
      if (entry.isDirectory()) await visit(absolute);
      else if (!/\.csv$/iu.test(entry.name)) {
        found.push(path.relative(root, absolute).split(path.sep).join('/'));
      }
    }
  }
  await visit(root);
  return found.sort();
}

// The bounded projection of a file. Everything a mapping decision needs, and nothing
// that scales with row count: 500 rows and 5 rows produce the same number of tokens.
// 一行列摘要的尾巴:类型、非空比、去重数,以及可能跟着的标记。
//
// 它是**给读这份摘要的人看的元数据**,不是列名的一部分。分开导出是因为有第二个读者:
// 一份交付的进货台账把整行抄成了字段 `label`,于是产品的每一个表头都印着
// 「购买日期 STRING 105/105 60U」——表头的大写样式还把 `60u` 变成了 `60U`。
// `derive` 现在按这个模式把尾巴剥掉,而模式只有这一处定义,不会两边各写一份再慢慢分家。
//
// 类型词按 `inferType` 真正会返回的那五个写,而且大小写都认。
//
// 上一版写的是 `[A-Z]+` —— 它一次都没匹配上过。模式是照着交付截图里的
// 「购买日期 STRING 105/105 60U」写的,而那一行的大写是**表头的 CSS 干的**:
// `tabular-data-pipeline.mjs` 的 `inferType` 返回的是 `string` / `number` / `boolean` /
// `date` / `empty`,`fileDigest` 拼出来的原文是 `购买日期 string 105/105 60u`。于是这道
// 剥离从上线起就是死代码,而钉住它的那条测试也照抄了截图里的大写,一直是绿的。
// 又一份交付的设备台账因此把 `设备类型 string 12/12 2u` 印成了表头。
// 大写形式一并认:一份 payload 完全可能是照着渲染后的表头抄的。
export const COLUMN_DIGEST_TAIL = /\s+(?:string|number|boolean|date|empty)\s+\d+\/\d+\s+\d+u(?:\s+(?:sensitive|unique))*$/iu;

/** 一行列摘要里的列名本身。不是摘要就原样返回。 */
export function columnNameOf(digest) {
  return String(digest ?? '').replace(COLUMN_DIGEST_TAIL, '').trim();
}

// 导出只为一件事:让测试拿**真剖析器**的输出来验上面那个模式,而不是拿手抄的字符串。
export function fileDigest(file) {
  return {
    path: file.path,
    rows: file.rowCount,
    // 只有名字的那一份。摘要里当然也有名字,但要拿到它得先按 `COLUMN_DIGEST_TAIL` 把尾巴
    // 剥掉 —— 这份文档是给「写 `fieldMap` 的人」读的,而这份文档自己说「每一个列名都在
    // 这里」。读它的不总是 JS:一次真实的运行用 python 打开这份剖析、按 `headers` 取列名、
    // 拿到 KeyError 就停了。`.manus/tabular-data-summary.json` 里的键名就叫 `headers`,
    // 这里跟它一致,而不是叫 `columns` —— 那个名字曾经让人把整串摘要抄成了列标签。
    //
    // 取自 `columns[].name` 而不是 `file.headers`:两者同序同值,但空白列名和重名列是
    // `tableOf` 改写过的,`columns[]` 是改写之后的那一份,也就是 `fieldMap` 必须写的那一份。
    headers: file.columns.map(column => column.name),
    // 键名说清楚这是摘要而不是名字。叫 `columns` 时,一份 payload 把整个字符串当成了
    // 列名抄走——那个读法在当时的键名下并非没有道理。
    columnDigests: file.columns.map(column => [
      column.name,
      column.inferredType,
      `${column.nonEmpty}/${file.rowCount}`,
      `${column.distinctCount}u`,
      ...(column.sensitive ? ['sensitive'] : []),
      ...(column.distinctCount === file.rowCount && file.rowCount > 1 ? ['unique'] : []),
    ].join(' ')),
    samples: file.samples,
  };
}

// Columns whose values never repeat, so an identity built on them survives
// `validateFixturePlan`'s uniqueness rule. Said before the mapping is written rather
// than after every row has been materialized against it.
function uniqueColumns(file) {
  return file.columns
    .filter(column => column.distinctCount === file.rowCount && file.rowCount > 1)
    .map(column => column.name);
}

export async function ingestRequest(appRoot, inputPath, { samples } = {}) {
  const root = path.resolve(appRoot);
  if (!inputPath) {
    return { status: 'blocked', detail: 'ingest needs the attachment: `forge data <root> <file.zip|dir>`' };
  }
  const definition = await readJson(path.join(root, CONTRACT));
  if (!definition) {
    return { status: 'blocked', detail: `no ${CONTRACT} under ${root}. Run \`forge scaffold\` first.` };
  }
  const input = await resolveInput(root, inputPath);
  const { summarizeTabularInput } = await upstream('tabular-data-pipeline.mjs');
  // 3 by default, not 5. The samples are most of the profile's size -- 24 files of 11
  // columns cost ~9.5k tokens at 5 rows -- and the third row of a column already shows
  // its value format. `--samples 5` is there for a file whose shape only reads on the
  // fifth row; the bound is the summarizer's own 3..5.
  const summary = await summarizeTabularInput({
    inputRoot: input.root,
    sampleLimit: Number(samples) || 3,
  });
  await mkdir(path.join(root, '.manus'), { recursive: true });
  await writeFile(path.join(root, SUMMARY), `${JSON.stringify(summary, null, 2)}\n`);
  const unread = await unreadFiles(input.root);

  const { createFixturePlan } = await upstream('generation-governance.mjs');
  const plan = createFixturePlan(definition);
  const byName = new Map((definition.app?.entities ?? []).map(entity => [entity.name, entity]));

  return {
    status: summary.fileCount > 0 ? 'mapping-required' : 'no-tabular-input',
    write: path.join(root, MAPPING),
    inputRoot: path.relative(root, input.root).split(path.sep).join('/'),
    read: { files: summary.fileCount, rows: summary.totalRows },
    // Named, because a summary that lists zero files reads identically to an
    // attachment that held no data.
    ...(unread.length > 0
      ? {
        NOT_READ: `${unread.length} attached file(s) are not CSV and were not read: ${unread.slice(0, 12).join(', ')}`,
        decide: 'Convert them to CSV and rerun, or say in your handover that they are not in the product.',
      }
      : {}),
    rules: [
      'You are mapping columns to fields. You are not transcribing rows: every row of '
        + 'every file below is read by `forge data <root> --apply`, and none of them '
        + 'passes through your context.',
      'Every file below must be accounted for: give it a `sources` entry, or list it in '
        + '`skip` to record that this product does not model it. An attachment usually '
        + 'holds files for parts of the business the app has no entity for.',
      'Every column of a mapped file must appear as a key in `fieldMap`. Map it to a '
        + 'field name, or to `null` to record that it is deliberately not imported. A '
        + 'column you simply leave out is rejected -- that is how a real 单价 column '
        + 'goes missing from a product whose gates all passed.',
      '`identityColumns` names the column, or the columns joined together, that make a '
        + 'row unique. Initial records must have distinct identities, and on a purchase '
        + 'ledger the item name alone is not unique across months. `uniqueColumns` '
        + 'below lists the ones that already are. It may also name a `constants` key, '
        + 'which is how two files feeding one entity are told apart when only the file '
        + 'name carries the difference — two 月度费用 ledgers both holding 月份 = 1月…12月 '
        + 'become `2025 · 1月` and `2026 · 1月`. Never add a synthetic unique column to '
        + 'the source instead: where the identity column repeats, its value becomes the '
        + "record's name on every list, card and dialog, and `--apply` refuses an "
        + 'identity that is a path into the attachment.',
      '`constants` supplies a field the source does not carry, for every row of that '
        + 'file — a department, a currency, a source tag, the year in its file name. Do '
        + 'not invent a per-row value here; a constant is a fact about the file, not '
        + 'about the row.',
      // Rule 6 used to read "import first, then `forge fixtures` for what the data does
      // not cover", and a run that followed it was refused by the gate that runs first:
      // `planProblems` blocks the import until the mapped rows carry every declared state,
      // and `fixtures` never plans an entity a `sources` entry maps, so the top-up it
      // promised had no step to happen in. Two of the three ways out it left — map a
      // column, set a constant — cannot add a state to a file that has fewer rows than
      // states either. What is true is narrower and is worth saying before the mapping is
      // written rather than after `--apply` refuses it.
      'An entity you map must carry every state the contract declares for it, in the rows '
        + 'of the files you map to it: `--apply` refuses the import otherwise, and nothing '
        + 'downstream tops it up. Cover them with a mapped column, translated by `valueMap` '
        + 'if the file spells them differently, or by `constants` on a file that is all one '
        + 'state. Where the business does not have a state, narrow the declared set with '
        + '`forge extend` — a file with fewer rows than states cannot carry them however it '
        + 'is mapped. `forge fixtures` comes after this and is for the entities no source '
        + 'maps at all.',
    ],
    shape: {
      schemaVersion: 1,
      skip: ['<a file below this product does not model>'],
      sources: [{
        path: '<one of the files below>',
        entity: '<one of the entities below>',
        identityColumns: ['<column>', '<column or a constants key>'],
        identityJoin: ' · ',
        constants: { '<field>': '<value for every row of this file>' },
        valueMap: { '<field>': { '<the value the file holds>': '<the value the contract declares>' } },
        fieldMap: { '<column>': '<field>', '<another column>': null },
      }],
    },
    entities: plan.entities.map(entry => ({
      entity: entry.entity,
      identityField: entry.identityField,
      ...(entry.stateField ? { stateField: entry.stateField, states: entry.expectedStates } : {}),
      fields: (byName.get(entry.entity)?.fields ?? []).map(field => field.name).join(' '),
    })),
    files: summary.files.map(file => ({
      ...fileDigest(file),
      uniqueColumns: uniqueColumns(file),
    })),
    next: `Write the mapping to ${MAPPING}, then \`forge data ${appRoot} --apply\`.`,
  };
}

// The rows an imported entity opens with, with the identity the fixture plan is
// checked against resolved.
//
// The identity field has to be unique -- the plan rejects the entity otherwise -- and
// for imported rows it usually already is: a roster's 姓名, an asset's 资产编号. A ledger
// is the case that is not. 207 rows of one attachment repeated 农夫山泉19L桶装水 because
// the office buys the same water every month, and that is the data being right rather
// than the mapping being wrong.
//
// So the column value is kept while it distinguishes the row, and the row falls back to
// its mapped identity -- the join of `identityColumns` -- only where it does not. Both
// orderings of a plain `||` are wrong, and this was the second: the column value alone
// cannot be widened into uniqueness, so `Widen identityColumns until each row is
// distinct` was a remedy that could not work however many rounds were spent on it. The
// mapped identity alone is the other one -- it overwrites 名称 with `2026-03 · 12` and
// loses the description the page exists to show.
export function fixtureRecords(entry, rows, repairColumn = null) {
  // 这个领域自己说标识可以重复,那重复就不是缺陷,顶替也不该发生。
  //
  // `primaryFieldRepeats` 一路编译到计划条目的 `identityRepeats`,而 `validateFixturePlan`
  // 是**唯一**读它的地方 —— 导入这一侧三个函数都不认识它。于是一份声明了「同一车牌可以有多条
  // 登记」「同一箱水每月都买」的载荷,导入时照样被顶替成 mapped identity,再被下面那道
  // 「记录按来源文件命名」的门拒掉。实测一份 24 文件的档案在这条路上转了十几轮,最后的出路是
  // 往每个 CSV 里合成一列 `MONTHLYEXPENSE2025-0001` —— 也就是这道门本来要挡的那件事,换了个
  // 拼法。声明在,却没人读,等于没声明。
  const repeated = repeatedIdentities(entry, rows);
  return rows.map(record => ({
    ...record.data,
    [entry.identityField]:
      (!repeated.has(record.data?.[entry.identityField]) && record.data?.[entry.identityField])
      // 顶替值优先用这批行自己的某一列,再退到 mapped identity。见 `identityRepair`。
      || (repairColumn ? record.data?.[repairColumn] : null)
      || record.id,
  }));
}

// 当这批行自己带着答案时,用那一列顶替,而不是拒绝。
//
// 上一版是拒绝 + 点名候选列,而拒绝只是把「做对」变成了作者的一次往返 —— 今天同一个仓里
// 刚证明过一遍:一道门只要「绕过去」比「照做」便宜,买到的就是绕过去那一版,文案写得多严厉
// 都一样(那次是回声门,答案是把请求的词前置到标签上)。三次实测面对这条拒绝的回应,都是再
// 合成一列行号。所以能机械决定的时候就机械决定。
//
// 判据要窄,因为「唯一」不等于「是这条记录的名字」:手机号也是每行一个不同值,把它印成记录
// 名比印一个行号更糟。所以三条一起要求 ——
//   * 恰好一列符合。两列以上,哪一列是名字是业务判断,不该由代码替它选,退回拒绝并列出候选;
//   * 剖析器没给它打 `sensitive`(手机号 / 邮箱 / 身份证在 `SENSITIVE_HEADER` 里就被打上了);
//   * 每一行都非空且互不相同,而且是能当名字读的文本 —— 纯数字列(数量、金额)是度量不是名字。
// 命中的那一列会被回报,不是静默改写:作者仍然可以在 `identityColumns` 里另作决定。
const NAMEABLE = /\p{L}/u;

// 剖析器给某一列打过 `sensitive` 的,永远不是这条记录的名字。两处调用共用一个口径。
export function sensitiveColumns(profiledColumns, rows) {
  const names = new Set();
  for (const record of rows) {
    for (const column of (profiledColumns.get(String(record?.source?.file ?? '')) ?? [])) {
      if (column?.sensitive) names.add(column.name);
    }
  }
  return names;
}

export function identityRepair(entry, rows, sensitive = new Set()) {
  const columns = new Map();
  for (const record of rows) {
    for (const [column, value] of Object.entries(record?.data ?? {})) {
      if (column === entry.identityField || sensitive.has(column)) continue;
      const text = value === undefined || value === null ? '' : String(value).trim();
      (columns.get(column) ?? columns.set(column, []).get(column)).push(text);
    }
  }
  const candidates = [...columns]
    .filter(([, values]) => values.length === rows.length
      && values.every(value => value.length > 0 && NAMEABLE.test(value))
      && new Set(values).size === rows.length)
    .map(([column]) => column);
  return candidates.length === 1 ? candidates[0] : null;
}

// The rows whose identity column did not distinguish them, so `fixtureRecords` above
// replaced the value the page names the record by with the row's mapped identity.
//
// Separate from `fixtureRecords` rather than returned by it: that function is what the
// plan is built from and its shape is read in three places, while this is a question
// asked once, on the way to a refusal.
// 哪些标识值真的算「重复」。声明了 `identityRepeats` 的实体一个都不算。
// 三处调用共用一个口径,否则顶替、回退和拒绝会各按各的算。
export function repeatedIdentities(entry, rows) {
  if (entry?.identityRepeats === true) return new Set();
  const seen = new Set();
  const repeated = new Set();
  for (const record of rows) {
    const value = record.data?.[entry.identityField];
    if (seen.has(value)) repeated.add(value);
    else seen.add(value);
  }
  return repeated;
}

export function identityFallbackRows(entry, rows) {
  const repeated = repeatedIdentities(entry, rows);
  return rows.filter(record => {
    const value = record.data?.[entry.identityField];
    return repeated.has(value) || !value;
  });
}

// A record whose name, on every surface, is a path into the attachment it came from.
//
// `fixtureRecords` falls back to the mapped identity when the identity column repeats,
// and that fallback is only ever as readable as `identityColumns` is. A measured run met
// `N of M row(s) have no <identity>` on partially-filled spreadsheet rows, could not widen
// its way out of it, and wrote a synthetic `_source_row` column holding `beverages.csv:2`
// into all 24 files to get past it. Every gate then passed: the ids were unique, the rows
// were real, the columns were mapped. The product shipped a 月度费用 table whose 月份
// column read `monthly-expense-2025.csv:2` on 28 of 32 rows and an 员工资产 table naming
// 21 of its 91 people `equipment-roster.csv:4`, and the run's own next step was to prefix
// those values so the fixtures gate would stop reporting them as duplicates -- the label
// being changed to satisfy a gate while the product got worse.
//
// So it is refused here, where the remedy is: `identityColumns` may now name a
// `constants` key (see `mappedIdentity`), which is how a file's own year or ledger name
// joins the identity without a synthetic column and without a path on screen.
//
// Matched against the row's own source file, not against a general idea of what a path
// looks like: the basename is a file reference by any reading, and the stem is one only
// when a row pointer is beside it.
//
// 「行号必须是 `source.row` 那个数」是这道门漏掉一整份产品的原因。
//
// 那次的合成列写的是 `beverages.csv:2` —— 带后缀、带真行号,两条都命中。下一份交付换了个
// 写法:`computer monitor inventory 第1行`。没有后缀,所以第一条不中;`第1行` 是从 1 数的
// **展示序号**,而 `source.row` 把表头也数进去,所以第二条也不中。于是 12 条记录在列表、
// 卡片、仪表盘「最近更新」和关系单元格里全部叫「表名 + 第N行」,而那份 CSV 自己有一列
// `设备型号（详细介绍） string 12/12 12u unique` —— 12 行 12 个不同值,标记着 unique,
// 正是这条记录的名字。剖析摘要早就把它印出来了。
//
// 所以不再问「这个数字对不对得上」,只问「名字后面剩下的是不是一个行指针」:`:2`、`第2行`、
// `row 2`、`#2` 都是。前缀也不只认文件名 —— 实体自己的名字同样是个指针,而两者哪个在前
// 取决于映射怎么写的,这道门不该依赖那个。
// 只在 `identityFallbackRows` 这批行上问,它们的身份列本来就已经重复或为空了。
// 行号写在数字前面还是后面,是语言决定的:`第1行` / `row 1` / `#1` / `:2` 都是同一件事。
const ROW_POINTER = /^[^\p{L}\p{N}]*(?:row|line|no\.?|第)?\s*\d+\s*(?:行|row|line)?[^\p{L}\p{N}]*$/iu;

// 行号要独立成数,不能是另一个数里的一截。
//
// 旧写法是 `id.includes(String(row))` —— 一个纯子串。为这道门写测试时它当场误报了:
// 型号 `BenQ MA270U` 来自 `BenQ.csv` 的第 2 行,`"BenQ MA270U".includes("2")` 为真,
// 于是一个完全正常的产品型号被判成「指向来源文件的行」。只在已经降级的那批行上问,
// 不代表可以随便命中。
const standaloneNumber = row => new RegExp(`(?<!\\d)${String(row)}(?!\\d)`, 'u');

// 大小写和连字符不改变「这是文件名」这件事。
//
// 又一次实测的逃法:把 `monthly-expense-2025.csv` 写成 `MONTHLYEXPENSE2025-0001` 塞进每一行。
// 它读起来像业务编号,其实是文件名去掉连字符、转成大写、后面缀一个序号 —— 于是
// `id.startsWith(stem)` 不成立,这道门看不见,24 个 CSV 的记录在首页上全叫
// `MONTHLYEXPENSE2025-0001` / `BEVERAGESTATISTICS-0001`。所以两边先折叠成
// 「小写 + 只留字母数字」再比,拼法上的花样就都归一了。
const foldForMatch = value => String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');

function pointsAtItsSource(id, stems, row) {
  const numeric = /^\d+$/u.test(String(row ?? ''));
  const folded = foldForMatch(id);
  for (const stem of stems) {
    if (!stem) continue;
    if (numeric && id.includes(stem) && standaloneNumber(row).test(id)) return true;
    if (id.startsWith(stem) && ROW_POINTER.test(id.slice(stem.length).trim())) return true;
    const foldedStem = foldForMatch(stem);
    if (foldedStem.length >= 4 && folded.startsWith(foldedStem)
      && ROW_POINTER.test(folded.slice(foldedStem.length))) return true;
  }
  return false;
}

export function sourceReferenceIdentities(entry, rows) {
  const hits = [];
  for (const record of identityFallbackRows(entry, rows)) {
    const file = String(record?.source?.file ?? '');
    if (!file) continue;
    const basename = path.basename(file);
    const stem = basename.replace(/\.[^.]+$/u, '');
    const id = String(record?.id ?? '');
    const referencesFile = id.includes(basename)
      || pointsAtItsSource(id, [stem, String(entry?.entity ?? '')], record?.source?.row);
    if (referencesFile) hits.push({ id, file });
  }
  return hits;
}

// 这一句话本身,拿出来能单独验。
//
// 这些行自己带着答案:1:1 唯一的那一列就是这条记录的名字。那份设备台账里是
// `设备型号（详细介绍）` —— 12 行 12 个不同值,`forge data` 的列摘要早就给它打了 `unique`
// 标记。上一版的修复建议是「加宽 identityColumns」,一句正确但抽象的话,而三次实测里它换来
// 的都是又合成一列行号。所以这里把候选列直接点名。
//
// 而且把同一条记录的两个名字并排说出来。收到的原话是「按理你应该显示点击链接跳转进去的内容
// 啊」:列表、卡片和仪表盘「最近更新」印的是 `computer monitor inventory 第1行`,点进这条
// 记录、它自己的表格里写着 `BenQ MA270U`。名字一直在数据里,只是没被选成身份列 —— 两个名字
// 摆在一起,比说「身份列重复了」更快让人认出这是什么毛病。
export function sourceReferenceProblem(entry, records, referenced) {
  const distinct = new Map();
  for (const record of records) {
    for (const [column, value] of Object.entries(record ?? {})) {
      if (value === undefined || value === null || value === '') continue;
      (distinct.get(column) ?? distinct.set(column, new Set()).get(column)).add(String(value));
    }
  }
  const unique = [...distinct]
    .filter(([column, values]) => column !== entry.identityField && values.size === records.length)
    .map(([column]) => column);
  const sample = records.find(record => record?.[entry.identityField] === referenced[0].id);
  const shownInside = unique.length > 0 ? sample?.[unique[0]] : undefined;
  return `${entry.entity}: ${referenced.length} of ${records.length} row(s) would be named after the `
    + `file they came from — e.g. ${JSON.stringify(referenced[0].id)} in \`${entry.identityField}\`, `
    + 'which every list, card and dialog prints as this record\'s name. '
    + (shownInside === undefined || shownInside === null || shownInside === ''
      ? ''
      : `Open that same record and its own \`${unique[0]}\` reads `
        + `${JSON.stringify(String(shownInside))} — one record, two names, and the one on every `
        + 'surface is the one that names the spreadsheet. ')
    + 'The identity column repeats on those rows, so the mapped identity stands in for it, and '
    + `the mapped identity here is a pointer into ${referenced[0].file} rather than anything the `
    + 'business calls this record. '
    + (unique.length > 0
      ? 'These imported columns already hold a different value on every one of the '
        + `${records.length} rows, which is what an identity is: `
        + `${unique.slice(0, 4).map(column => `\`${column}\``).join(', ')}`
        + `${unique.length > 4 ? ` +${unique.length - 4} more` : ''}. Point `
        + '`identityColumns` at one of them.'
      : 'Build `identityColumns` out of values the business has — it may name a `constants` key '
        + 'as well as a source column, so a fact only the file carries (its year, its ledger) can '
        + 'join the identity.')
    + ' Do not synthesize a row-number column to get past this: three measured runs did, and each '
    + 'shipped a product whose records are named after the spreadsheet they came out of.';
}

// What the mapping would produce, checked against the rules the fixture plan is
// validated by -- before the rows are written, so a bad mapping costs one message
// rather than a materialize, a merge and a rejected plan.
export function planProblems(entry, entity, records) {
  const problems = [];
  if (records.length < 2) {
    problems.push(`${entry.entity}: ${records.length} row(s) imported, and an entity that opens with data needs at least two`);
  }
  const identities = records.map(record => record?.[entry.identityField]);
  const blank = identities.filter(value => value === undefined || value === null || value === '').length;
  if (blank > 0) problems.push(`${entry.entity}: ${blank} row(s) have no ${entry.identityField}`);
  const duplicates = entry.identityRepeats === true
    ? []
    // `validateFixturePlan` 免除声明了 `identityRepeats` 的实体,这里没有 —— 两处对同一份
    // 计划给出相反的判决,而先跑的是这里,所以那条声明在导入路径上从来没生效过。
    : identities.filter((value, index) => identities.indexOf(value) !== index);
  if (duplicates.length > 0) {
    // Every repeated value, not the first. A measured run widened `identityColumns` for
    // the one value it was shown, reran, was shown the next, and did that three rounds
    // running -- the second and third were a blank string and a date that differed only
    // by a leading space, which is one edit once you can see all three.
    const values = [...new Set(duplicates.map(value => JSON.stringify(value)))];
    problems.push(
      `${entry.entity}: ${duplicates.length} row(s) repeat a value of ${entry.identityField} `
      + `(${values.slice(0, 8).join(', ')}${values.length > 8 ? ` +${values.length - 8} more` : ''}). `
      + 'Widen `identityColumns` until each row is distinct — it may name a `constants` key '
      + 'as well as a source column, which is the way two files feeding one entity are told '
      + 'apart when only the file name carries the difference.',
    );
  }
  if (entry.stateField && entry.expectedStates?.length > 0) {
    const observed = new Set(records.map(record => record?.[entry.stateField]));
    const missing = entry.expectedStates.filter(state => !observed.has(state));
    // A row holds one state, so `rows < states` is not a mapping mistake — it is the
    // arithmetic, and two of the three remedies below cannot touch it. Measured on a
    // two-row 餐段 file against four declared states: the run was told to map a column,
    // set a constant, or narrow the contract, tried the first two against a file that
    // holds two rows, and came back to the identical refusal each time. Naming the
    // shortfall is the difference between one edit and a round trip per remedy.
    //
    // The other half of that loop was the profile's own rule 6, which said to import
    // first and let `forge fixtures` cover what the data does not — see `ingestRequest`.
    // It cannot: this gate blocks the import before `fixtures` is reached, and `fixtures`
    // only plans entities no `sources` entry maps. So the sentence is said here too, at
    // the moment somebody is deciding what to do about it.
    if (missing.length > 0 && records.length < entry.expectedStates.length) {
      problems.push(
        `${entry.entity}: ${records.length} imported row(s) cannot carry the `
        + `${entry.expectedStates.length} declared states of ${entry.stateField} — no `
        + `${missing.join(', ')}. A row holds one state, so mapping a column or setting `
        + '`constants` only redistributes the rows there are: either the source that '
        + 'carries the other states is missing from `sources`, or the states are declared '
        + 'wider than this business runs and `forge extend` should narrow them. '
        + '`forge fixtures` will not add the missing rows afterwards — it plans the '
        + 'entities no source maps, and this entity has one.',
      );
    } else if (missing.length > 0) {
      problems.push(
        `${entry.entity}: the imported rows carry no ${entry.stateField} of ${missing.join(', ')}. `
        + 'Map a column onto it and translate the file\'s vocabulary with `valueMap` '
        + '(a 是/否 column becomes 已验收/待验收 that way), set it in `constants`, or narrow '
        + 'the declared states with `forge extend` if the business does not have them. '
        + '`forge fixtures` will not add them afterwards: it plans the entities no source '
        + 'maps, and this entity has one.',
      );
    }
  }
  const declared = new Set((entity?.fields ?? []).map(field => field.name));
  const unknown = [...new Set(records.flatMap(record => Object.keys(record)))]
    .filter(name => name !== entry.identityField && !declared.has(name));
  if (unknown.length > 0) {
    problems.push(
      `${entry.entity}: the mapping targets fields the entity does not declare: ${unknown.join(', ')}. `
      + 'Use `forge extend` to add them, or map those columns to null.',
    );
  }
  return problems;
}

// Every row the import would reject, in one pass.
//
// `materializeTabularImport` throws on the first offending row, which is right for an
// import -- nothing should be written from a mapping that does not hold -- and wrong for
// the report the run reads. Measured on a 24-file attachment: eleven consecutive
// `forge data <root> --apply` calls, each blocked on one thing, ten minutes and about
// twenty-four model turns between the first and the import that went through. Five of
// those rounds were `TABULAR_IMPORT_INVALID: <file> row <n> lacks <columns>` -- five
// files, one row each, discovered one round at a time. Two were the same file twice,
// because fixing the identity columns changed which rows were blank.
//
// So when the import throws, this reads the same files the same way and reports all of
// it: every file whose headers the mapping does not cover, every file whose rows lack an
// identity, with how many and where. It runs only on the failure path, so a mapping that
// holds pays nothing for it. `forge fixtures` was given the same treatment for the same
// reason and the explain topic is `fixture-rounds`.
export async function importProblems(root, mapping) {
  const { columnIsMapped, identityCandidates, identityColumnsOf, identityParts, identityShortfall, rowsAsObjects, tableOf } = await upstream('tabular-data-pipeline.mjs');
  // Which entities already say their identity may repeat.
  //
  // Read here because the remedy for "no combination of these columns is distinct" depends
  // on it and on nothing else in this loop: with the declaration the answer is "pick the
  // column that names the record best"; without it the answer is a `redomain`. Saying the
  // wrong one of those cost a measured 24-file run its whole session.
  const repeats = new Set(
    (await readFile(path.join(root, 'industry/fixture-plan.json'), 'utf8')
      .then(raw => JSON.parse(raw).entities ?? [])
      .catch(() => []))
      .filter(entry => entry?.identityRepeats === true)
      .map(entry => String(entry.entity)),
  );
  const problems = [];
  for (const source of mapping.sources ?? []) {
    const relativePath = String(source?.path ?? '');
    const file = path.join(root, SOURCE_DIR, relativePath);
    const text = await readFile(file, 'utf8').catch(() => null);
    if (text === null) {
      problems.push(`${relativePath}: the mapping names it and it is not under ${SOURCE_DIR}`);
      continue;
    }
    const { headers, rawHeaders, rows, aliases } = tableOf(text);
    const unmapped = headers
      .filter((header, index) => !columnIsMapped(source, header, String(rawHeaders[index] ?? '')));
    if (unmapped.length > 0) {
      problems.push(`${relativePath}: ${unmapped.length} source column(s) are not in \`fieldMap\`: `
        + `${unmapped.join(', ')}. Map each to an entity field, or to null.`);
    }
    const identity = identityColumnsOf(source).join(' + ');
    const blank = [];
    const blankColumns = new Set();
    const records = rowsAsObjects(headers, rows, aliases);
    for (const [index, record] of records.entries()) {
      const { id, missing } = identityParts(record, source);
      if (id) continue;
      blank.push(index + 2);
      for (const column of missing) blankColumns.add(column);
    }
    if (blank.length > 0) {
      // Computed here rather than inside the message: this loop already has the file open,
      // and the refusal it produces is otherwise an instruction to go and read the profile.
      problems.push(`${relativePath}: ${blank.length} of ${rows.length} row(s) have no ${identity} `
        + `— rows ${blank.slice(0, 8).join(', ')}${blank.length > 8 ? ` (+${blank.length - 8})` : ''}. `
        + identityShortfall(source, [...blankColumns], identityCandidates(headers, records), {
          identityRepeats: repeats.has(String(source?.entity ?? '')),
          entity: String(source?.entity ?? ''),
        }));
    }
  }
  return problems;
}

// Every class of problem this mapping has, in one pass, before anything is written.
//
// `importProblems` above collects one class — the rows and columns — and it was added
// because five consecutive rounds were spent on that class alone. It did not fix the
// shape of the loop, only its width: `applyIngest` runs four blocking stages in sequence
// (files accounted for, rows mapped, plan admissible, receipt intact) and each one
// returns on its first finding, so a run learns about the classes one round trip at a
// time however wide each message is.
//
// Measured on the same 24-file attachment, after `importProblems` had already landed:
// nine `--apply` calls to import 1,657 rows. The order was identity → lifecycle states →
// receipt → duplicate identity → image repetition → duplicate counts. Every one of those
// was decidable from the same files at the same moment; they were reported in sequence
// because they are *checked* in sequence.
//
// So the checks run together and the report is grouped by class. Two properties keep it
// honest: nothing is written before it passes (the real materialization still runs
// afterwards and still throws on the first bad row — a report is not a permission), and
// a stale profile short-circuits everything, because every other finding here is computed
// from files the profile no longer describes.
export async function dryRunProblems(root, mapping, summary, definition) {
  const { createHash } = await import('node:crypto');
  const { columnIsMapped, identityColumnsOf, identityShortfall, mappedRecords, tableOf } = await upstream('tabular-data-pipeline.mjs');
  const { createFixturePlan } = await upstream('generation-governance.mjs');
  // Which entities already declare that their identity may repeat.
  //
  // Two functions in this file call `identityShortfall` and this is the one that runs on the
  // ordinary path — `importProblems` runs only after the materializer has already thrown.
  // Passing the flag to one of them and not the other is how a run gets told to declare
  // something it declared: measured on a 24-file archive, the message said 「Declare
  // `primaryFieldRepeats: true`」 about a payload that had it on every ledger.
  const identityRepeatsBy = new Set((definition?.app?.entities ?? [])
    .filter(entity => entity?.primaryFieldRepeats === true)
    .map(entity => String(entity.name)));

  // The envelope, first and on its own. `materializeTabularImport` rejects these before it
  // opens a file, and a source with no `fieldMap` has no rows to have problems about — so
  // reporting them beside row-level findings would be reporting on sources that were never
  // read. Found while testing this gate: a mapping missing `schemaVersion` passed the whole
  // dry run and was refused one stage later, which is exactly the round trip being removed.
  const envelope = [];
  if (mapping?.schemaVersion !== 1) envelope.push('`schemaVersion` must be 1');
  if (!Array.isArray(mapping?.sources) || mapping.sources.length === 0) {
    envelope.push('`sources` must be a non-empty array — every file the profile listed is '
      + 'either mapped here or named in `skip`');
  }
  for (const source of mapping?.sources ?? []) {
    const relativePath = String(source?.path ?? '(no `path`)');
    const missing = [
      !source?.entity && '`entity`',
      !(source?.idColumn || (Array.isArray(source?.identityColumns) && source.identityColumns.length > 0))
        && '`identityColumns`',
      (!source?.fieldMap || typeof source.fieldMap !== 'object') && '`fieldMap`',
    ].filter(Boolean);
    if (missing.length > 0) envelope.push(`${relativePath}: incomplete source mapping — needs ${missing.join(', ')}`);
  }
  if (envelope.length > 0) return { envelope, stale: [], mapping: [], plan: [] };

  const byPath = new Map((summary.files ?? []).map(file => [file.path, file]));
  const stale = [];
  const mappingProblems = [];
  const rowsByEntity = new Map();

  for (const source of mapping.sources ?? []) {
    const relativePath = String(source?.path ?? '');
    const file = path.join(root, SOURCE_DIR, relativePath);
    const bytes = await readFile(file).catch(() => null);
    if (bytes === null) {
      mappingProblems.push(`${relativePath}: the mapping names it and it is not under ${SOURCE_DIR}`);
      continue;
    }
    // Cheap, and it decides whether anything else here is worth reading. `--apply` hashes
    // every source against the profile at the very end; doing it first turns the run's
    // most confusing refusal ("source receipt differs" ×5, after four other rounds) into
    // its first one, with the reason attached.
    const profiled = byPath.get(relativePath);
    const sha = createHash('sha256').update(bytes).digest('hex');
    if (profiled && profiled.sha256 && profiled.sha256 !== sha) stale.push(relativePath);

    const { headers, rawHeaders, rows, aliases } = tableOf(bytes.toString('utf8'));
    const unmapped = headers
      .filter((header, index) => !columnIsMapped(source, header, String(rawHeaders[index] ?? '')));
    if (unmapped.length > 0) {
      mappingProblems.push(`${relativePath}: ${unmapped.length} source column(s) are not in \`fieldMap\`: `
        + `${unmapped.join(', ')}. Map each to an entity field, or to null.`);
    }
    const identity = identityColumnsOf(source).join(' + ');
    const mapped = mappedRecords({ ...source, path: relativePath }, headers, rows, aliases);
    if (mapped.blank.length > 0) {
      mappingProblems.push(`${relativePath}: ${mapped.blank.length} of ${rows.length} row(s) have no `
        + `${identity} — rows ${mapped.blank.slice(0, 8).join(', ')}`
        + `${mapped.blank.length > 8 ? ` (+${mapped.blank.length - 8})` : ''}. `
        + identityShortfall(source, mapped.blankColumns, mapped.identityCandidate, {
          identityRepeats: identityRepeatsBy.has(String(source?.entity ?? '')),
          entity: String(source?.entity ?? ''),
        }));
    }
    if (!rowsByEntity.has(source.entity)) rowsByEntity.set(source.entity, []);
    rowsByEntity.get(source.entity).push(...mapped.records);
  }

  if (stale.length > 0) return { envelope: [], stale, mapping: [], plan: [] };

  // The plan half, on the rows that *did* map. A file with blank rows contributes the
  // rest of itself here rather than nothing, which is what lets the lifecycle-state
  // finding and the identity finding arrive together instead of two rounds apart.
  const expected = createFixturePlan(definition);
  const existing = await readJson(path.join(root, PLAN)) ?? expected;
  const entitiesByName = new Map((definition.app?.entities ?? []).map(entity => [entity.name, entity]));
  const planProblemList = [];
  for (const blank of expected.entities) {
    const entry = (existing.entities ?? []).find(item => item.entity === blank.entity) ?? blank;
    const rows = rowsByEntity.get(entry.entity);
    if (!rows?.length) continue;
    // 和 `applyIngest` 同一个顶替口径。
    //
    // 这一步是驱动真产物才看见的:修复接在 `applyIngest` 上,而这道 dry-run 闸门跑在它前面
    // 且自己调 `fixtureRecords` —— 于是身份列重复的那批行在这里就被判成「重复值」拦掉,
    // 修复一次都没轮到。两处必须问同一个问题,否则等于没接。
    const profiled = new Map((summary.files ?? []).map(file => [file.path, file.columns ?? []]));
    planProblemList.push(...planProblems(
      entry,
      entitiesByName.get(entry.entity),
      fixtureRecords(entry, rows, identityRepair(entry, rows, sensitiveColumns(profiled, rows))),
    ));
  }
  return { envelope: [], stale: [], mapping: mappingProblems, plan: planProblemList };
}

export async function applyIngest(appRoot) {
  const root = path.resolve(appRoot);
  const mapping = await readJson(path.join(root, MAPPING));
  if (!mapping) {
    return { status: 'blocked', detail: `no ${MAPPING} under ${root}. Run \`forge data <root> <attachment>\` first.` };
  }
  const summary = await readJson(path.join(root, SUMMARY));
  if (!summary) {
    return { status: 'blocked', detail: `no ${SUMMARY}. Run \`forge data <root> <attachment>\` first.` };
  }
  const definition = await readJson(path.join(root, CONTRACT));
  const [{ materializeTabularImport, verifyTabularDataImport }, { createFixturePlan }] = await Promise.all([
    upstream('tabular-data-pipeline.mjs'),
    upstream('generation-governance.mjs'),
  ]);

  // Every file the profile listed must be accounted for.
  //
  // An attachment holds files for parts of the business the app does not model -- a
  // 24-file 归档.zip against a two-entity domain is normal. That is a decision, though,
  // and the same rule as the column-level one applies: a file left out on purpose is
  // named in `skip`, a file left out by accident is caught here. Without this the
  // import silently covered one of two files and the receipt gate failed downstream
  // with `row counts differ: summary=39, source=35`, which reads as data loss.
  const mapped = new Set((mapping.sources ?? []).map(source => String(source?.path ?? '')));
  const skipped = new Set((mapping.skip ?? []).map(entry => String(entry)));
  const unaccounted = (summary.files ?? [])
    .map(file => file.path)
    .filter(file => !mapped.has(file) && !skipped.has(file));
  const filesUnaccounted = unaccounted.length === 0 ? [] : [
    `${unaccounted.length} profiled file(s) are neither mapped nor skipped: ${unaccounted.join(', ')}. `
    + 'Add a `sources` entry for each, or list it in `"skip": [...]` to record that this product '
    + 'does not model it.',
  ];

  // Everything decidable from the files, decided here, together. What follows still
  // refuses on its own terms — this is a report, not a permission — but on a mapping that
  // needs work it is the difference between one round and four.
  const dry = await dryRunProblems(root, mapping, summary, definition).catch(() => null);
  if (dry?.envelope?.length > 0) {
    return {
      status: 'blocked',
      detail: `TABULAR_MAPPING_INVALID: ${dry.envelope.length} problem(s) in the mapping itself`,
      mapping: dry.envelope,
      fix: `Fix these in ${MAPPING} first — a source with no \`fieldMap\` has no rows to check, `
        + 'so nothing else could be reported until they are. Nothing was written.',
    };
  }
  if (dry?.stale?.length > 0) {
    return {
      status: 'blocked',
      detail: `TABULAR_IMPORT_RECEIPT_INVALID: ${dry.stale.length} source file(s) no longer match `
        + `the profile taken of them: ${dry.stale.join(', ')}`,
      fix: 'These were edited after `forge data <root> <attachment>` ran, so the profile '
        + 'describes files that no longer exist and every other check would be reporting on the '
        + 'wrong rows. Re-profile — `forge data <root> <the same attachment, or '
        + `${SOURCE_DIR}>\` — then \`--apply\` again. Cleaning the source files *before* the `
        + 'first profile avoids this round entirely. Nothing was written.',
    };
  }
  // The same batch, with the file-accounting finding inside it.
  //
  // This check used to return on its own, one round trip in front of everything below,
  // and nothing about it needed to: it is decided from `mapping` and `summary` — the two
  // documents the batch already holds — and, unlike the envelope above, it stops nothing
  // else from being computed. A file left out of `sources` is the *expected* first-draft
  // mistake, because the profile's own rules say an attachment usually holds files the
  // app has no entity for; so the common shape of a first `--apply` was: round one names
  // the unmapped file, round two names the unmapped columns and the missing states that
  // were true the whole time. Reproduced on a three-file attachment against a two-entity
  // contract — three consecutive refusals, `0.1s` of command each, a model turn apiece.
  //
  // Reported under `unmappedFiles`, not `files`: `files` is what the *profile* calls the
  // documents it described, and dajgo-nocode's `compactProfile` reads that key to decide it
  // is holding a profile. Named `files`, this refusal was compacted as though it were one —
  // every finding replaced by `{}` on its way to the reader, and `forge/data-profile.json`,
  // the document the mapping is written from, overwritten with the refusal. Found by
  // running the wrapper rather than this function.
  //
  // The envelope and the stale receipt keep their own returns and their own reasons: a
  // source with no `fieldMap` has no rows to report on, and a profile that no longer
  // describes the files makes every other finding here a statement about the wrong rows.
  // This one has no such reason, and it was the round trip the batch existed to remove.
  if (dry && (dry.mapping.length > 0 || dry.plan.length > 0 || filesUnaccounted.length > 0)) {
    const counted = dry.mapping.length + dry.plan.length + filesUnaccounted.length;
    return {
      status: 'blocked',
      detail: `the mapping has ${counted} problem(s) across `
        + `${[filesUnaccounted.length && 'the files it accounts for', dry.mapping.length && 'the rows it maps', dry.plan.length && 'the plan it would produce'].filter(Boolean).join(', ')}`,
      ...(filesUnaccounted.length > 0 ? { unmappedFiles: filesUnaccounted } : {}),
      ...(dry.mapping.length > 0 ? { rows: dry.mapping } : {}),
      ...(dry.plan.length > 0 ? { plan: dry.plan } : {}),
      fix: `Every one of these blocks the import and every one is fixable in ${MAPPING} now — `
        + 'they are reported together because they were all decidable from the same files at the '
        + 'same moment, and reporting them in sequence is what used to cost a round trip each. '
        + `Fix them all, then rerun \`forge data <root> --apply\` once. Nothing was written to ${PLAN}.`,
      ...(dry.mapping.length > 0 && dry.plan.length > 0
        ? {
          note: 'The `plan` findings are computed on the rows that did map, so a file listed '
            + 'under `rows` contributes the rest of itself above. Fixing its identity columns '
            + 'can add rows and change what `plan` says — re-read both after the next run.',
        }
        : {}),
    };
  }
  // The dry run threw, so nothing above spoke for this. The check predates the batch and
  // must not disappear with it: an unmapped file is what made the receipt gate report
  // `row counts differ: summary=39, source=35` — data loss, six stages downstream.
  if (!dry && filesUnaccounted.length > 0) {
    return { status: 'blocked', detail: filesUnaccounted[0], fix: 'Nothing was written.' };
  }

  let receipt;
  try {
    receipt = await materializeTabularImport({
      inputRoot: path.join(root, SOURCE_DIR),
      appRoot: root,
      mapping,
    });
  } catch (error) {
    const detail = String(error?.message ?? error);
    // The thrown message names one row; this names every one of them, so the mapping is
    // fixed once rather than round by round.
    const problems = /TABULAR_(?:IMPORT|MAPPING)_INVALID/u.test(detail)
      ? await importProblems(root, mapping).catch(() => [])
      : [];
    return {
      status: 'blocked',
      detail,
      ...(problems.length > 1
        ? {
          problems,
          fix: `Every one of these blocks the import. Fix them all in ${MAPPING}, then rerun `
            + '`forge data <root> --apply` once — the message above is only the first one the '
            + 'importer reached.',
        }
        : {}),
    };
  }

  // Read back from the asset the receipt hashes rather than from an in-memory list:
  // the file is what the seed will hold, and the gate below compares against it.
  const ndjson = await readFile(path.join(root, receipt.recordAsset), 'utf8');
  const imported = ndjson.split('\n').filter(Boolean).map(line => JSON.parse(line));
  const byEntity = new Map();
  for (const record of imported) {
    if (!byEntity.has(record.entity)) byEntity.set(record.entity, []);
    byEntity.get(record.entity).push(record);
  }

  const expected = createFixturePlan(definition);
  const existing = await readJson(path.join(root, PLAN)) ?? expected;
  const entitiesByName = new Map((definition.app?.entities ?? []).map(entity => [entity.name, entity]));
  const problems = [];
  const filled = [];
  const repaired = [];
  const profiledColumns = new Map((summary.files ?? []).map(file => [file.path, file.columns ?? []]));
  const entities = expected.entities.map(blank => {
    const entry = (existing.entities ?? []).find(item => item.entity === blank.entity) ?? blank;
    const rows = byEntity.get(entry.entity);
    if (!rows) return entry;
    // The identity field has to be unique -- the fixture plan rejects the entity
    // otherwise -- and for imported rows it usually already is: a roster's 姓名, an
    // asset's 资产编号. A ledger is the case that is not. 207 rows of one attachment
    // repeated 农夫山泉19L桶装水 because the office buys the same water every month, and
    // that is the data being right rather than the mapping being wrong.
    //
    // So the column value is kept while it distinguishes the row, and the row falls back
    // to its mapped identity -- the join of `identityColumns` -- only where it does not.
    // Both orderings of a plain `||` are wrong, and this was the second: the column value
    // alone cannot be widened into uniqueness, so `Widen identityColumns until each row is
    // distinct` was a remedy that could not work however many rounds were spent on it.
    // The identity alone is the other one -- it overwrites 名称 with `2026-03 · 12` and
    // loses the description the page exists to show.
    // 顶替值从哪来:先问这批行自己有没有一列能当名字(`identityRepair`),没有才退到
    // mapped identity —— 后者才是 `sourceReferenceIdentities` 要拦的那种「表名 + 行号」。
    //
    // `profiledColumns` 是这个函数自己的:`byPath` 住在 `dryRunProblems` 里,照着写就是一句
    // `ReferenceError`,而且只在有行落到顶替上时才抛 —— 单测碰不到,驱动真产物第一下就抛了。
    const repairColumn = identityRepair(entry, rows, sensitiveColumns(profiledColumns, rows));
    const records = fixtureRecords(entry, rows, repairColumn);
    problems.push(...planProblems(entry, entitiesByName.get(entry.entity), records));
    const referenced = sourceReferenceIdentities(entry, rows);
    if (referenced.length > 0) {
      problems.push(sourceReferenceProblem(entry, records, referenced));
    }
    if (repairColumn && identityFallbackRows(entry, rows).length > 0) {
      repaired.push({
        entity: entry.entity,
        identityField: entry.identityField,
        namedBy: repairColumn,
        rows: identityFallbackRows(entry, rows).length,
        note: `\`${entry.identityField}\` repeats on ${identityFallbackRows(entry, rows).length} of `
          + `${records.length} imported row(s), so those records would have been named after the `
          + `file they came from. \`${repairColumn}\` holds a different value on every row and `
          + 'reads as a name, so it is what those records are called instead. It is the only '
          + 'column here that qualifies — two candidates and this is a business judgement, so '
          + 'the import refuses instead and names them.',
        decide: `If the business calls these records something else, say so in `
          + '`identityColumns` and rerun — this is reported, not silent.',
      });
    }
    filled.push({ entity: entry.entity, records: records.length });
    // `source: 'imported'` is provenance, and the fixtures gate reads it: its
    // same-value-in-two-columns check asks whether a *generator* copied one business fact
    // into two columns, and on rows that came off a real ledger the answer is that the
    // ledger says so. 价格 == 单价 on a quantity-of-one purchase and 入职日期 == 领用日期
    // for someone issued a laptop on their first day are the data being right. A measured
    // run paid four `redomain` rounds to that gate and passed it in the end by prefixing
    // the values.
    return { ...entry, mode: 'initial-data', source: 'imported', records };
  });

  if (problems.length > 0) {
    return {
      status: 'blocked',
      detail: 'the mapping imports rows the fixture plan would reject',
      problems,
      fix: `Edit ${MAPPING} and rerun \`forge data <root> --apply\`. Nothing was written to ${PLAN}.`,
    };
  }

  // The gate runs before the plan is written, not after. Summary rows, source rows and
  // materialized rows are one number, and the asset hashes to what the receipt says; a
  // silent truncation is the failure mode an import has that hand-authoring does not.
  // Writing first meant a failed gate still left a fixture plan on disk under a message
  // promising nothing had been written -- found by running the stage for real.
  let verified;
  try {
    verified = await verifyTabularDataImport({ appRoot: root, only: [...mapped] });
  } catch (error) {
    return {
      status: 'blocked',
      detail: String(error?.message ?? error).slice(0, 1500),
      fix: `Nothing was written to ${PLAN}.`,
    };
  }

  const plan = { ...existing, ...expected, entities, pendingEntityNames: entities
    .filter(entry => entry.mode === 'pending')
    .map(entry => entry.entity) };
  await writeFile(path.join(root, PLAN), `${JSON.stringify(plan, null, 2)}\n`);

  return {
    status: 'imported',
    verified,
    seeded: filled,
    ...(repaired.length > 0 ? { identityRepairs: repaired } : {}),
    rows: receipt.importedRows,
    // Said out loud: this is the number that did not enter the context window.
    contextCost: `0 rows. ${receipt.importedRows} rows went from ${receipt.sources.length} `
      + `file(s) into ${PLAN} without passing through the model.`,
    stillPending: plan.pendingEntityNames,
    next: plan.pendingEntityNames.length > 0
      ? `forge fixtures ${appRoot} — for the entities the attachment does not cover: ${plan.pendingEntityNames.join(', ')}`
      : `forge fixtures ${appRoot} — to confirm nothing is left to author.`,
  };
}
