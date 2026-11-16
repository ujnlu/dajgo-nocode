/** Calendar dates use UTC arithmetic so daylight-saving transitions cannot skip a day. */
export type RecurrenceRule =
  | { unit: 'month' | 'year' | 'day'; interval?: number }
  | { unit: 'weekday'; weekday: number; ordinal: number }
  | { unit: 'once' };
export type RecurrenceSpec = {
  dateField: string;
  frequencyField?: string;
  rules?: Readonly<Record<string, RecurrenceRule>>;
};
const DAY = 86400000;
export function dayKey(value: unknown, timezone = 'UTC'): string | null {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const date = new Date(value + 'T00:00:00Z');
    return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value ? value : null;
  }
  // A `dateRange` column stores one ISO interval scalar, `2026-08-15/2026-08-19` — the shape
  // `record-fields.tsx:191` splits on `/` to format and `entity-form.tsx:659` splits to fill
  // its two date inputs. Without this branch `new Date(...)` sees the whole string, answers
  // Invalid Date, and `dayKey` returns null; `occurrences` then buckets nothing and the
  // calendar renders **a whole month of empty cells** while the records sit on the list page
  // one click away with their dates plainly visible. Measured: the one factory pack whose
  // calendar subject carries only a `dateRange` (`project-management/task-calendar`) mounted
  // the real TemporalCalendarView and still showed nothing in any cell.
  //
  // The anchor is the start. A range does occupy every day it spans, but this function answers
  // "which single cell seeds this record" and `occurrences` grows the span from that seed — so
  // answering with the end would shift every entry later by the range's own length.
  //
  // Deliberately strict about both halves being real dates: a half-typed `2026-08-15/` is a
  // form mid-edit, not a range. And it cannot be left to fall through — `new Date('2026-08-15/')`
  // does not fail, it answers `2026-08-14`, one day early, silently. A record would land on the
  // calendar on a day neither half of its own value names. So an interval-shaped string that is
  // not a whole interval resolves to nothing; the permissive branch below is for ISO timestamps
  // and epoch numbers, and neither of those carries a `/` after a leading calendar date.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}\//.test(value)) {
    const interval = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(value);
    return interval ? dayKey(interval[1], timezone) : null;
  }
  const date = new Date(value as string | number);
  if (!Number.isFinite(+date)) return null;
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
export function addDays(key: string, days: number): string {
  return new Date(Date.parse(key + 'T00:00:00Z') + days * DAY).toISOString().slice(0, 10);
}
function monthDate(year: number, month: number, day: number): string {
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, last))).toISOString().slice(0, 10);
}
export function occurrences(record: Record<string, unknown>, spec: RecurrenceSpec, from: string, through: string): string[] {
  const seed = dayKey(record[spec.dateField]);
  const rule = spec.rules?.[String(record[spec.frequencyField ?? ''] ?? '')] ?? { unit: 'once' };
  if (!dayKey(from) || !dayKey(through) || from > through) return [];
  if (rule.unit !== 'weekday' && !seed) return [];
  if (rule.unit === 'once') return seed && seed >= from && seed <= through ? [seed] : [];
  const begin = new Date((seed ?? from) + 'T00:00:00Z');
  const interval = Math.max(1, Math.floor(('interval' in rule ? rule.interval : 1) ?? 1));
  const out: string[] = [];
  if (rule.unit === 'day') {
    const offset = Math.max(0, Math.ceil((Date.parse(from) - +begin) / DAY / interval));
    for (let date = addDays(seed!, offset * interval); date <= through; date = addDays(date, interval)) out.push(date);
    return out;
  }
  const start = new Date(from + 'T00:00:00Z');
  const end = new Date(through + 'T00:00:00Z');
  for (let month = start.getUTCFullYear() * 12 + start.getUTCMonth(); month <= end.getUTCFullYear() * 12 + end.getUTCMonth(); month++) {
    const year = Math.floor(month / 12), index = month % 12;
    let date: string;
    if (rule.unit === 'weekday') {
      if (rule.weekday < 0 || rule.weekday > 6 || rule.ordinal < 1 || rule.ordinal > 5) continue;
      const first = new Date(Date.UTC(year, index, 1)).getUTCDay();
      const day = 1 + (rule.weekday - first + 7) % 7 + (rule.ordinal - 1) * 7;
      if (day > new Date(Date.UTC(year, index + 1, 0)).getUTCDate()) continue;
      date = monthDate(year, index, day);
    } else {
      const elapsed = month - (begin.getUTCFullYear() * 12 + begin.getUTCMonth());
      const step = rule.unit === 'year' ? 12 * interval : interval;
      if (elapsed < 0 || elapsed % step !== 0) continue;
      date = monthDate(year, index, begin.getUTCDate());
    }
    if (date >= from && date <= through && (!seed || date >= seed)) out.push(date);
  }
  return out;
}
export function completedThisPeriod(value: unknown, now = Date.now(), timezone = 'UTC'): boolean {
  if (!value) return false;
  return dayKey(value, timezone)?.slice(0, 7) === dayKey(now, timezone)?.slice(0, 7);
}
