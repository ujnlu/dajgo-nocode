export type AutonumberFormat = {
  prefix?: string;
  date?: 'YYYYMMDD' | 'YYYYMM' | 'YYYY';
  padding?: number;
  scope?: string;
  /** A field on the same record whose value partitions the sequence: one series per city, per year, per tenant. */
  scopeBy?: string;
  separator?: string;
};

/**
 * 前缀里的 `{field}` 换成这条记录该列的值；没有模板就原样返回。与 `scopeBy` 搭配：分区让每座
 * 城市各自从 0001 起，模板让两个分区的编号不撞成同一个主字段值（`Macaé-0001` / `Piracicaba-0001`）。
 */
export function partitionedFormat(format: AutonumberFormat, record: Record<string, unknown>): AutonumberFormat {
  const prefix = format.prefix ?? '';
  if (!/\{[A-Za-z_][A-Za-z0-9_]*\}/u.test(prefix)) return format;
  return { ...format, prefix: prefix.replace(/\{([A-Za-z_][A-Za-z0-9_]*)\}/gu, (_match, name: string) => String(record[name] ?? '').trim()) };
}

/** A declared document format works before the first fixture or record exists. */
export function formattedAutonumber(
  existing: readonly unknown[],
  format?: AutonumberFormat,
  now = new Date(),
): string | undefined {
  if (!format) return undefined;
  const padding = format.padding ?? 4;
  if (!Number.isInteger(padding) || padding < 1 || padding > 12) {
    throw new Error('Invalid autonumber padding: expected an integer between 1 and 12');
  }
  if (format.date && !['YYYYMMDD', 'YYYYMM', 'YYYY'].includes(format.date)) {
    throw new Error('Invalid autonumber date format');
  }
  const date = now.toISOString().slice(0, 10).replaceAll('-', '');
  const dateLength = format.date === 'YYYY' ? 4 : format.date === 'YYYYMM' ? 6 : 8;
  const separator = format.separator ?? '';
  // A prefix that already ends with the separator does not get a second one. Measured on a
  // delivered fleet console: `{ prefix: "REQ-", date: "YYYYMM", separator: "-" }` -- the
  // help says the prefix carries its own punctuation, and the author wrote both -- numbered
  // every new request `REQ--202609-0001` beside seeded `REQ-202608-0001` rows. Same column,
  // two shapes, and the acceptance reader saw it on the first row it opened. Trimmed once,
  // never more: `--` as a deliberate prefix stays `--`.
  const declaredPrefix = format.prefix ?? '';
  const trimmedPrefix = separator && declaredPrefix.endsWith(separator)
    ? declaredPrefix.slice(0, -separator.length)
    : declaredPrefix;
  const parts = [trimmedPrefix, format.date ? date.slice(0, dateLength) : ''].filter(Boolean);
  const prefix = parts.join(separator) + (parts.length ? separator : '');
  let highest = 0;
  for (const value of existing) {
    const text = String(value ?? '');
    if (!text.startsWith(prefix)) continue;
    const suffix = text.slice(prefix.length);
    if (!/^\d+$/u.test(suffix)) continue;
    const number = Number(suffix);
    if (Number.isSafeInteger(number)) highest = Math.max(highest, number);
  }
  if (!Number.isSafeInteger(highest + 1)) throw new Error('Autonumber sequence exhausted');
  return `${prefix}${String(highest + 1).padStart(padding, '0')}`;
}
