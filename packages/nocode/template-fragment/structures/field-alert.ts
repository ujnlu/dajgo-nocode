export type FieldHighlightRule = { readonly operator: 'lt'; readonly value: number } | { readonly operator: 'beforeToday' };

export function fieldAlert(field: { readonly highlightWhen?: FieldHighlightRule }, value: unknown, now = new Date()): boolean {
  const rule = field.highlightWhen;
  if (!rule || value === null || value === undefined || String(value).trim() === '') return false;
  if (rule.operator === 'lt') {
    const numeric = Number(String(value).replace(',', '.'));
    return Number.isFinite(numeric) && Number.isFinite(rule.value) && numeric < rule.value;
  }
  if (rule.operator === 'beforeToday') {
    const raw = String(value).slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
    const date = new Date(raw + 'T00:00:00');
    if (!Number.isFinite(date.getTime())) return false;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return date.getTime() < today.getTime();
  }
  return false;
}
