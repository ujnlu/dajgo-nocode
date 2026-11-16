// Persisted datetime values are epoch milliseconds; imports can supply ISO dates.
// Converting a number to a date string first makes otherwise valid records vanish.
export function recordDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const numeric = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^-?\d{11,16}$/u.test(value) ? Number(value) : null;
  const date = numeric === null ? new Date(String(value)) : new Date(numeric);
  return Number.isFinite(date.getTime()) ? date : null;
}
