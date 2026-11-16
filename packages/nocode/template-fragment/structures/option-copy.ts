// What a closed option reads as.
//
// One function, because the answer was three answers. A field whose `type` is `status`
// carries `optionLabels` on its own contract — the pack's own words for its own values —
// and exactly one surface looked them up: `StatusChip`, and only for the entity's
// *lifecycle* field. Every other closed option went to `formatFieldValue`, which is
// handed the field's `type` and not the field, and so printed the storage slug.
//
// Measured on a delivered Portuguese fitness console. 「Situação」 read `Ativo` /
// `Pausado` because it is the lifecycle; on the same row 「Tipo de wearable」 read `none`
// / `fitbit` / `apple_watch`, and elsewhere 「Grupo muscular」 read `chest`,
// 「Dia da semana」 read `tuesday`, 「Fonte dos dados」 read `manual`, 「Período de
// cobrança」 read `monthly`, and the trend chart's bars were labelled `apple_watch` and
// `garmin`. Every one of those words was in the contract already.
//
// The shape of that defect is why this is a function rather than three inline lookups:
// each surface had to independently remember, and two of the three did not. A fourth
// surface added later gets it by calling this.
type OptionCarrier = {
  readonly optionLabels?: Readonly<Record<string, string>>;
};

/**
 * The declared copy for a stored value, or the value unchanged.
 *
 * Unchanged is the correct answer for three real cases and not a fallback to paper over
 * a missing lookup: a field with no closed options at all, a value the pack's own
 * `optionLabels` does not name (a record written before an option was added), and a
 * bucket key a chart made up (a month, a date). Nothing here invents a word.
 */
export function optionCopy(field: OptionCarrier | null | undefined, value: unknown): unknown {
  const labels = field?.optionLabels;
  if (!labels || value === null || value === undefined) return value;
  // Keyed on the stored string. A boolean or a number is never a closed option's value in
  // this contract, and coercing one to look it up would let `optionLabels: {"1": "…"}`
  // rewrite a quantity.
  if (typeof value !== 'string') return value;
  return Object.hasOwn(labels, value) ? labels[value] : value;
}
