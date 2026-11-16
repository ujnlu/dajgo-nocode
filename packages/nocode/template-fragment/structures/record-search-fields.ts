type SearchField = {
  readonly name: string;
  readonly type?: string;
  readonly relationEntity?: string;
};

// Search uses every readable scalar, independently of a card's summary budget.
// File URLs, relation IDs and rich-text markup are not their displayed values.
const NON_TEXT_VALUES = new Set([
  'relation', 'file', 'attachment', 'document', 'image', 'photo', 'picture',
  'video', 'movie', 'richtext', 'password',
]);

/** The caller must apply the actor's readable-field projection first. */
export function recordSearchFields(fields: readonly SearchField[]): readonly string[] {
  return fields
    .filter(field => !field.relationEntity && !NON_TEXT_VALUES.has(String(field.type ?? '').toLowerCase()))
    .map(field => field.name);
}
