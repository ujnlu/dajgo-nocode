type Field = { readonly name: string; readonly type?: string; readonly options?: readonly string[] };

// The author's identity is a byline; a contribution's long text is its body.
export function contributionBodyField(fields: readonly Field[], display: string): string {
  return fields.find(field => field.type?.toLowerCase() === 'longtext')?.name ?? display;
}

// A one-choice child record (reaction, vote, acknowledgement) needs no dialog when
// its parent is already bound. Any additional input keeps the complete form.
export function oneChoiceSubmission(fields: readonly Field[], relation: string): Field | null {
  if (!fields.some(field => field.name === relation)) return null;
  const questions = fields.filter(field => field.name !== relation);
  const choice = questions[0];
  return questions.length === 1 && choice.options && choice.options.length > 1
    && choice.options.length <= 6 ? choice : null;
}

export function newestContributions<T extends Record<string, unknown>>(rows: readonly T[], fields: readonly Field[]): T[] {
  const date = fields.find(field => ['datetime','createdtime','timestamp'].includes(field.type?.toLowerCase() ?? ''));
  if (!date) return [...rows];
  const instant = (row: T) => {
    const value = row[date.name];
    const parsed = typeof value === 'number' ? value : Date.parse(String(value ?? ''));
    return Number.isFinite(parsed) ? parsed : 0;
  };
  return [...rows].sort((left, right) => instant(right) - instant(left));
}
