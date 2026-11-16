/**
 * `value` is an exact match on a closed set; `text` is a substring on a free-text column;
 * `from`/`to` an inclusive UTC day interval. They compose.
 *
 * `text` was missing, and its absence changed what `filterFields` means. The only two
 * controls this stack drew were a date range and a `<select>` built from every distinct
 * value in the loaded page — so naming a barcode or a product name as a filter column
 * produced a dropdown with one entry per row. `payload-help` has always said "a chooser
 * for a closed set, **a box for free text**"; the box did not exist. Measured on a
 * Turkish product catalogue whose request asks in as many words for 「输入条形码，列表过滤
 * 出对应产品」: twelve products, twelve barcode options, and no way to type one.
 */
export type RecordFilterValue = { value?: string; text?: string; from?: string; to?: string };
export type RecordFilterValues = Record<string, RecordFilterValue>;

/** Closed values compose with an inclusive UTC date interval. Missing dates fail active ranges. */
export function filterRecordSet<T extends Record<string, unknown>>(
  records: readonly T[],
  filters: RecordFilterValues,
  normalize: (field: string, value: unknown) => string = (_field, value) =>
    String(value ?? ""),
): readonly T[] {
  return records.filter((record) =>
    Object.entries(filters).every(([field, filter]) => {
      if (filter.value && normalize(field, record[field]) !== filter.value)
        return false;
      // Substring, case-insensitive, and locale-aware: a reader typing `kablo` should
      // find `Kablosuz`, and one typing `ürün` should not have to reproduce the umlaut's
      // exact casing. Trimmed, so a trailing space from a barcode scanner is not a filter
      // that matches nothing.
      if (filter.text && filter.text.trim() !== '') {
        const needle = filter.text.trim().toLocaleLowerCase();
        const hay = String(record[field] ?? '').toLocaleLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if (!filter.from && !filter.to) return true;
      const raw = record[field];
      if (raw === null || raw === undefined || raw === "") return false;
      const date = new Date(typeof raw === "number" ? raw : String(raw));
      if (!Number.isFinite(date.getTime())) return false;
      const day = date.toISOString().slice(0, 10);
      return (
        (!filter.from || day >= filter.from) && (!filter.to || day <= filter.to)
      );
    }),
  );
}
