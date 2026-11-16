// 批量录入的判断层：解析、列映射、逐行校验。没有 React，没有 `@/contract`。
//
// 拆出来的理由和 `trend-series.ts`、`month-window.ts` 一样：一个导入只有类型是从边界带进来
// 的纯 `.ts` 模块可以被 `node --test` 直接导入，于是「引号里的逗号」「千分位」「布尔怎么写」
// 这些规则是**跑出来**的，不是拿正则去扫自己源码扫出来的。这个文件里藏得住的正好是那类东西：
// 一个多算一列的解析器、一个把 0 当成空的校验、一个把 `1,980.00` 读成 1 的数字判断。
//
// 为什么这一层存在：一份交付的行政运营控制台被评审记「批量费用导入只是『上传附件』」——
// 页面确实有 CSV/Excel 和图片控件，但那只是两个 file 字段，没有解析、没有列映射、没有行级
// 校验、没有成功/失败回执。渲染器知道实体声明了哪些字段，所以这一整套是可泛化的：任何一张
// 声明了 `create` 的列表都能有，而且不需要谁去手写页面。
//
// 不假装能做的两件事，写在这里而不是让人去发现：`.xlsx` 是一个 zip 装的 XML，要读它就得给
// 每个生成产品塞一个电子表格解析器，而电子表格本来就能另存为 CSV;图片里的费用明细要 OCR,
// 这一层给不出来。对话框把接受的格式说清楚,不含糊。

export type ImportField = {
  readonly name: string;
  readonly label?: string;
  readonly type?: string;
  readonly required?: boolean;
  // `derived` 的列不从表单收,也就不该从表格收 —— 见 `payload derive` 对这个键的说明。
  readonly derived?: boolean;
  // 编译后的契约把 options 归一成了裸字符串（见 `field-render.tsx` 的 `DeclaredField`）。
  readonly options?: readonly string[];
  // 存储值 → 人看的标签。表格里写的是「热菜」,契约存的是 `hot`:两种都认,存的是值。
  readonly optionLabels?: Readonly<Record<string, string>>;
};

/** 一列源数据映射到哪个字段，`null` 表示这一列不导入。 */
export type ColumnMapping = Readonly<Record<string, string | null>>;

export type CellProblem = { readonly column: string; readonly field: string; readonly why: string };

export type PlannedRow = {
  /**
   * 电子表格里的行号：表头是第 1 行，第一条数据是第 2 行。
   *
   * 数的是**记录**不是文本行。一个带换行的备注单元格在文本编辑器里占两行，在 Excel 里仍然
   * 占一行 —— 而人是打开 Excel 去找那一行的，不是打开文本编辑器。实测：一份第 3 条记录的
   * 备注跨两行的文件，这里报第 4 行，Excel 里那条记录也在第 4 行。
   */
  readonly line: number;
  readonly values: Record<string, unknown>;
  readonly problems: readonly CellProblem[];
};

const BOM = '﻿';

// 表头行里在引号之外出现得最多的那个分隔符。
//
// 不猜 locale：`csv-export.ts` 按小数点推导导出用哪个分隔符是对的（Excel 用系统列表分隔符
// 写文件），但**读**的时候文件已经在手上了，数一遍比推一遍准 —— 一个 zh-CN 的用户完全可能
// 收到同事从 de-DE Excel 导出的分号文件。
export function detectDelimiter(text: string): string {
  const line = firstLogicalLine(stripBom(text));
  let best = ',';
  let bestCount = 0;
  for (const candidate of [',', ';', '\t']) {
    const count = splitLine(line, candidate).length - 1;
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

// 表头那一行，按 RFC 4180 的引号规则算 —— `"备注, 含逗号",金额` 的第一个换行才是行尾，
// 引号里的换行不是。数分隔符之前先把这件事做对，否则一个带换行备注的文件会在第一步就错。
function firstLogicalLine(text: string): string {
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '"') {
      if (quoted && text[index + 1] === '"') index += 1;
      else quoted = !quoted;
      continue;
    }
    if (!quoted && (char === '\n' || char === '\r')) return text.slice(0, index);
  }
  return text;
}

function stripBom(text: string): string {
  return text.startsWith(BOM) ? text.slice(BOM.length) : text;
}

// 一行拆成若干单元格。引号成对，引号内的引号写成两个。
function splitLine(line: string, delimiter: string): string[] {
  const cells: string[] = [];
  let current = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (quoted) {
      if (char === '"') {
        if (line[index + 1] === '"') { current += '"'; index += 1; } else quoted = false;
      } else current += char;
      continue;
    }
    if (char === '"') { quoted = true; continue; }
    if (char === delimiter) { cells.push(current); current = ''; continue; }
    current += char;
  }
  cells.push(current);
  return cells;
}

/**
 * 整个文件拆成表头加数据行。
 *
 * 行的切分和单元格的切分是同一趟：引号里的 CRLF 属于这个单元格，不是行尾。分两趟做（先按
 * `\n` split 再逐行解析）是这类解析器最常见的那个缺陷 —— 一个带多行备注的导出文件会被切成
 * 一堆列数不齐的碎行，而每一行看起来都像「用户填错了」。
 */
export function parseDelimited(
  text: string, delimiter = detectDelimiter(text),
): { header: string[]; rows: string[][] } {
  const source = stripBom(text);
  const rows: string[][] = [];
  let current = '';
  let quoted = false;
  const flush = () => {
    rows.push(splitLine(current, delimiter));
    current = '';
  };
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    // 原样累进本行的**文本**，切分交给 `splitLine` —— 两处各自只做一件事。引号里的一对
    // `""` 一起吞掉且不翻转状态，否则第二个引号会被当成闭合，本行剩下的逗号全部变成列边界。
    if (char === '"') {
      if (quoted && source[index + 1] === '"') {
        current += '""';
        index += 1;
      } else {
        quoted = !quoted;
        current += '"';
      }
      continue;
    }
    if (!quoted && (char === '\n' || char === '\r')) {
      if (char === '\r' && source[index + 1] === '\n') index += 1;
      flush();
      continue;
    }
    current += char;
  }
  if (current !== '') flush();
  const [header = [], ...body] = rows;
  // 整行全空的丢掉：表格导出末尾的空行、以及中间用来分节的空行，都不是记录。
  return { header: header.map(cell => cell.trim()), rows: body.filter(row => row.some(cell => cell.trim() !== '')) };
}

// 比较列名用的形状：去空白、去常见标点、全角转半角、小写。
// 「单价（元）」和「单价」要认成一列，「Unit Price」和「unit_price」也是。
function normalizeHeading(value: string): string {
  return value
    .replace(/[\s_\-/\\().,:：、（）【】\[\]{}]/gu, '')
    .replace(/[！-～]/gu, char => String.fromCharCode(char.charCodeAt(0) - 0xFEE0))
    .toLocaleLowerCase();
}

/**
 * 每一列源数据猜一个目标字段。
 *
 * 顺序是判据：先按 label 精确、再按 name 精确、再按归一化后相等、最后才是包含关系。一个字段
 * 只被认领一次 —— 否则「单价」和「单价（含税）」会一起落到同一个字段上，后一列静默盖掉前一列，
 * 而预览里两列都显示「已映射」。
 *
 * 猜不到就是 `null`，让人在对话框里自己选。猜错比不猜坏：这一步的产物是要写进数据库的。
 */
export function guessMapping(
  header: readonly string[], fields: readonly ImportField[],
): ColumnMapping {
  const mapping: Record<string, string | null> = {};
  const taken = new Set<string>();
  const rounds: ((column: string, field: ImportField) => boolean)[] = [
    (column, field) => field.label === column,
    (column, field) => field.name === column,
    (column, field) => normalizeHeading(field.label ?? '') === normalizeHeading(column),
    (column, field) => normalizeHeading(field.name) === normalizeHeading(column),
    (column, field) => {
      const heading = normalizeHeading(column);
      const label = normalizeHeading(field.label ?? '');
      return heading.length >= 2 && label.length >= 2
        && (heading.includes(label) || label.includes(heading));
    },
  ];
  for (const column of header) mapping[column] = null;
  for (const round of rounds) {
    for (const column of header) {
      if (mapping[column] || column.trim() === '') continue;
      const found = fields.find(field => !taken.has(field.name) && round(column, field));
      if (!found) continue;
      mapping[column] = found.name;
      taken.add(found.name);
    }
  }
  return mapping;
}

// 一个数字单元格。空是空（不是 0），千分位、货币符号、全角空格和百分号后缀都去掉。
//
// `Number('')` 是 0，`Number(null)` 也是 0 —— 按那个读，一列空白会变成一列零，而零在费用台账
// 上是一个有意义的值。所以空必须先于解析被判掉。
export function numericCell(value: string): number | null {
  const cleaned = value.replace(/[\s ,¥$€£₺%]/gu, '');
  if (cleaned === '' || cleaned === '-') return null;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? parsed : null;
}

// 一天,和一个时刻。两个函数,因为 `date` 和 `datetime` 是两种字段,不是同一种的详略两版。
//
// 不走 `new Date(...)` 去**判定**：`new Date('1.16')` 在 V8 上是 2001 年 1 月 16 日，一列这样的
// 值会安静地落进数据库，而没有任何一层会说什么。所以先用下面这条正则把年月日拆出来，`Date`
// 只在拆完之后、拿已经校验过的数字用。
//
// 日期部分收 `2026/1/27`、`2026年1月27日`、`2026-01-27`；后面可以再跟一个时刻，也可以不跟。
const CALENDAR_DAY = String.raw`(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})\s*日?`;
// `T` 或空格分隔，秒和小数秒可省，末尾可以带 `Z` 或 `+09:00`。这是 ISO 8601 的形状，也是
// **本产品自己写出来的形状**：种子数据里每个 datetime 都是 `toISOString()`，导出就是这一串。
const CLOCK = String.raw`(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?`;
const DAY_ONLY = new RegExp(String.raw`^\s*${CALENDAR_DAY}\s*$`, 'u');
const DAY_AND_CLOCK = new RegExp(String.raw`^\s*${CALENDAR_DAY}\s*(?:[T\s]\s*${CLOCK})?\s*$`, 'u');

function calendarDay(year: string, month: string, day: string): string | null {
  const monthNumber = Number(month);
  const dayNumber = Number(day);
  if (monthNumber < 1 || monthNumber > 12 || dayNumber < 1 || dayNumber > 31) return null;
  return `${year}-${String(monthNumber).padStart(2, '0')}-${String(dayNumber).padStart(2, '0')}`;
}

/**
 * 一个日期单元格，归一成 `YYYY-MM-DD`。
 *
 * 带时刻的写法也收，取它落在的那一天 —— 一个 `date` 字段里写着 `2026-01-27T09:15:00Z`，人的
 * 意思是 1 月 27 日，把整行退回去帮不上任何忙。
 */
export function dateCell(value: string): string | null {
  const matched = DAY_AND_CLOCK.exec(value);
  if (!matched) return null;
  return calendarDay(matched[1], matched[2], matched[3]);
}

/**
 * 一个时刻单元格，归一成 `toISOString()` 那一串 —— 种子数据、服务端和 `formatFieldValue`
 * 三边已经在用的同一种写法。
 *
 * 这个函数此前不存在，`datetime` 字段和 `date` 字段一起走 `dateCell`，于是两件事同时成立：
 * 带时刻的值**一个都进不来**（整列判 `not-a-date`），不带时刻的值进来了但**时刻被丢掉**。
 * 第一件是一份交付的韩语安防控制台被记下的 major：管理员上传 8 行 vehicles-masked.csv,
 * 「최근 활동」列是 ISO 时间，8 行全判非日期，0 行可导入。而那份 CSV 的形状不是谁写错了 ——
 * **产品自己导出的就是这个形状**，`csv-export.ts` 写的是 `String(value)`，值是种子写的
 * `toISOString()`。导出再导回去，一行都不剩，这是这个渲染器自己的往返断裂。
 *
 * 只写了日子、没写时刻的，存那一天，不替人编一个钟点：`YYYY-MM-DD` 也是合法 ISO，
 * `formatFieldValue` 认，排序也和带时刻的那些排在一起。
 *
 * 没写时区的按**本地**读 —— 在表格里敲 `2026-01-27 09:15` 的人说的是自己表上的九点一刻,
 * 而种子生成器也正是先按本地分量拼、再 `toISOString()` 的。写了 `Z` 或 `+09:00` 就按写的读。
 */
export function dateTimeCell(value: string): string | null {
  const matched = DAY_AND_CLOCK.exec(value);
  if (!matched) return null;
  const [, year, month, day, hour, minute, second, zone] = matched;
  const dayText = calendarDay(year, month, day);
  if (dayText === null) return null;
  if (hour === undefined) return dayText;
  const hourNumber = Number(hour);
  const minuteNumber = Number(minute);
  const secondNumber = second === undefined ? 0 : Number(second);
  // 24:00 是 ISO 认的一天末尾，这里不认：它要么是别的系统的写法，要么是敲错了，而两种都
  // 不该被悄悄挪到第二天的零点。
  if (hourNumber > 23 || minuteNumber > 59 || secondNumber > 59) return null;
  const clock = `${String(hourNumber).padStart(2, '0')}:${String(minuteNumber).padStart(2, '0')}`
    + `:${String(secondNumber).padStart(2, '0')}`;
  // 带时区的那一串交给 `Date` 解析（分量都已经校验过了，'1.16' 那类输入到不了这里）；
  // 不带的按本地分量构造。
  const at = zone
    ? new Date(`${dayText}T${clock}${zone === 'Z' ? 'Z' : zone.replace(/^([+-]\d{2})(\d{2})$/u, '$1:$2')}`)
    : new Date(Number(year), Number(month) - 1, Number(day), hourNumber, minuteNumber, secondNumber);
  if (Number.isNaN(at.getTime())) return null;
  // 2 月 31 日在 `Date` 里会滚到 3 月 3 日 —— 一个不存在的日子被静默改成一个存在的日子，
  // 是比退回这一行更坏的结果。按本地分量构造的那一支能直接查回来；带时区的那一支查不了
  // （分量是另一个时区的），所以只在没带时区时查。
  if (!zone && at.getDate() !== Number(day)) return null;
  return at.toISOString();
}

// `x` 不在里面：中文表格里 `√`/`×` 成对，而英文表格里打勾也常写 `x` —— 同一个字母两种相反的
// 意思，认哪一种都会在另一种上把整列读反。含糊的就报问题，让人自己改，别猜。
// 每种产品语言里表格会写的那对词。对话框自己的报错就印着「예/아니오 값이 아님」,
// 而一份 ko-KR 产品的样例 CSV 里写的正是 예/아니오 —— 实测五行全部被拒,一行都进不去。
// 这张表按 `copy.ts` 支持的语言逐个补齐;`x` 仍然不在里面,理由见上。
const TRUE_WORDS = new Set(['是', '有', 'true', 'yes', 'y', '1', '√',
  '예', '네', 'はい', '有り', 'sim', 'sí', 'si', 'ja', 'oui', 'evet', 'да', 'نعم', 'ya', 'wahr', 'vrai', 'vero', 'verdadeiro']);
const FALSE_WORDS = new Set(['否', '无', '没有', 'false', 'no', 'n', '0', '×',
  '아니오', '아니요', 'いいえ', '無し', 'não', 'nao', 'nein', 'non', 'hayır', 'hayir', 'нет', 'لا', 'tidak', 'falsch', 'faux', 'falso']);

export function booleanCell(value: string): boolean | null {
  const word = value.trim().toLocaleLowerCase();
  if (TRUE_WORDS.has(word)) return true;
  if (FALSE_WORDS.has(word)) return false;
  return null;
}

/**
 * 一份映射好的表格变成一批待写入的记录，外加每个单元格的问题。
 *
 * 校验在这里做完，而不是交给服务端逐条试：一份 300 行的表格里有 4 行日期写错，逐条提交会得到
 * 4 次 400 和 296 次写入，而人要的是在**写之前**看见那 4 行是哪几行、错在哪。
 *
 * `relationChoices` 是关系字段的可选项（现有记录的标识 → id）。表格里写的是人看的名字，
 * 数据库要的是 id，这一步把它翻过来；翻不过来就是一个问题，不是一次静默的空值。
 */
export function planImport({
  header, rows, mapping, fields, relationChoices = {},
}: {
  readonly header: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly mapping: ColumnMapping;
  readonly fields: readonly ImportField[];
  readonly relationChoices?: Readonly<Record<string, readonly { id: string; label: string }[]>>;
}): PlannedRow[] {
  const byName = new Map(fields.map(field => [field.name, field]));
  const mapped = header
    .map((column, index) => ({ column, index, field: byName.get(mapping[column] ?? '') }))
    .filter((entry): entry is { column: string; index: number; field: ImportField } => Boolean(entry.field));
  return rows.map((row, offset) => {
    const values: Record<string, unknown> = {};
    const problems: CellProblem[] = [];
    for (const { column, index, field } of mapped) {
      const raw = (row[index] ?? '').trim();
      const label = field.label ?? field.name;
      if (raw === '') {
        if (field.required === true) {
          problems.push({ column, field: label, why: COPY_REQUIRED });
        }
        continue;
      }
      const converted = convertCell(raw, field, relationChoices[field.name] ?? []);
      if (converted.problem) problems.push({ column, field: label, why: converted.problem });
      else values[field.name] = converted.value;
    }
    // 声明了必填、但整列都没映射上的字段 —— 逐行报比整体报一句有用，因为修法是回到映射那一步。
    for (const field of fields) {
      if (field.required !== true) continue;
      if (mapped.some(entry => entry.field.name === field.name)) continue;
      problems.push({ column: '—', field: field.label ?? field.name, why: COPY_UNMAPPED });
    }
    return { line: offset + 2, values, problems };
  });
}

const COPY_REQUIRED = 'required';
const COPY_UNMAPPED = 'unmapped-required';

function convertCell(
  raw: string, field: ImportField, choices: readonly { id: string; label: string }[],
): { value?: unknown; problem?: string } {
  const type = String(field.type ?? 'text').toLocaleLowerCase();
  if (type === 'number' || type === 'currency' || type === 'percent') {
    const parsed = numericCell(raw);
    return parsed === null ? { problem: 'not-a-number' } : { value: parsed };
  }
  if (type === 'date') {
    const parsed = dateCell(raw);
    return parsed === null ? { problem: 'not-a-date' } : { value: parsed };
  }
  // `timestamp` 也在这里。`field-render.tsx` 的 `DATE_TYPES` 一直是三个类型,而这里只写了
  // 两个 —— 声明成 `timestamp` 的列会落到函数末尾那句 `return { value: raw }`,原样存进去,
  // 于是一列日期里混进一条谁也没校验过的字符串。
  if (type === 'datetime' || type === 'timestamp') {
    const parsed = dateTimeCell(raw);
    return parsed === null ? { problem: 'not-a-date' } : { value: parsed };
  }
  if (type === 'boolean') {
    const parsed = booleanCell(raw);
    return parsed === null ? { problem: 'not-a-boolean' } : { value: parsed };
  }
  if (type === 'status' || (field.options?.length ?? 0) > 0) {
    const options = field.options ?? [];
    const labels = field.optionLabels ?? {};
    const match = (cell: string) => options.find(option => option === cell)
      ?? options.find(option => normalizeHeading(option) === normalizeHeading(cell))
      // 人填表格写的是标签 —— 「热菜」而不是 `hot`。按标签也认,存的仍然是值。
      ?? options.find(option => labels[option] === cell)
      ?? options.find(option => normalizeHeading(labels[option] ?? '') === normalizeHeading(cell) && labels[option] !== undefined);
    // 一格多值的列(`multiSelect`)存的是数组,表格里一格写「직원,입주민」。原先按单值对表,
    // 两个各自合法的值拼在一起反而不合法 —— 和 `fixtures.mjs` 审校器踩过的同一个坑。
    if (/^(?:multiselect|multiselection|tags|checkboxes)$/u.test(type)) {
      const members = raw.split(/[,;|、]/u).map(part => part.trim()).filter(Boolean);
      const found = members.map(match);
      return found.some(option => option === undefined) ? { problem: 'not-an-option' } : { value: found };
    }
    const found = match(raw);
    // 闭集就是闭集：表格里写了别的词，写进去就是一个不在生命周期里的状态，看板上会多出
    // 一列没人能移出去的记录。宁可这一行不导入。
    return found === undefined ? { problem: 'not-an-option' } : { value: found };
  }
  if (type === 'relation') {
    const found = choices.find(choice => choice.label === raw || choice.id === raw)
      ?? choices.find(choice => normalizeHeading(choice.label) === normalizeHeading(raw));
    return found ? { value: found.id } : { problem: 'no-such-record' };
  }
  return { value: raw };
}

/** 可以直接提交的那些行 —— 一个问题都没有的。 */
export const importableRows = (planned: readonly PlannedRow[]) =>
  planned.filter(row => row.problems.length === 0);

export type ImportReceipt = {
  /** Rows the server accepted, counted by the loop that submitted them. */
  readonly created: number;
  readonly refused: readonly { readonly line: number; readonly why: string }[];
  readonly skipped: number;
  /**
   * What the entity's own records say happened, when the surface could re-read them.
   * `null` when no readback was available — absent, never guessed at.
   */
  readonly landed: number | null;
};

/**
 * The receipt, reconciled against the records rather than against the loop that wrote them.
 *
 * 「成功写入 300 条」was, until this, a client-side counter: it incremented whenever
 * `create` did not throw. That is the whole of the silent-200 family stated as a success
 * message — a write the server answers `200` to and does not persist (a rule that returns
 * early, a field the projection drops, a transaction that rolls back after the response is
 * framed) leaves the counter at 300 and the table at 0, and the reader is *told* it worked.
 * A delivered 行政费用 console had its import judged a blocker on exactly this shape.
 *
 * So the number that goes on the receipt beside 「成功写入」 is a re-read: count the
 * entity's records before, count them after, and report the delta. `created` is kept
 * beside it rather than replaced, because the two disagreeing is itself the finding and
 * collapsing them into one number would hide it.
 *
 * A concurrent write by somebody else moves the delta too — which is why a mismatch is
 * reported as something to check rather than as a failure, and why `landed` is `null`
 * rather than `0` when the surface has no way to re-read. Nothing here invents a number.
 */
export function reconcileImport({ created, refused, skipped, before, after }: {
  readonly created: number;
  readonly refused: readonly { readonly line: number; readonly why: string }[];
  readonly skipped: number;
  readonly before: number | null;
  readonly after: number | null;
}): ImportReceipt {
  const landed = typeof before === 'number' && typeof after === 'number'
    ? Math.max(0, after - before)
    : null;
  return { created, refused, skipped, landed };
}

/** Whether the receipt has to say the two numbers disagree. */
export function importUnderDelivered(receipt: ImportReceipt): boolean {
  return typeof receipt.landed === 'number' && receipt.landed < receipt.created;
}
