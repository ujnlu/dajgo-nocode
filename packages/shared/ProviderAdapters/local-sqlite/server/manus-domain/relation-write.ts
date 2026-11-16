type RelationField = { name: string; relation?: unknown; referenceFrom?: { via: string; field: string } };

/** Validate only new/changed references; historical links survive target deletion. */
export function relationWriteProblem(
  fields: readonly RelationField[],
  input: Record<string, unknown>,
  current: Record<string, unknown> | undefined,
  resolve: (entity: string, reference: string, field: RelationField) => Record<string, unknown> | undefined,
  readable: (entity: string, record: Record<string, unknown>, field: RelationField) => boolean,
): string | null {
  for (const field of fields) {
    const target = typeof field.relation === 'string' ? field.relation
      : field.relation && typeof field.relation === 'object' ? (field.relation as { entity?: unknown }).entity : undefined;
    const via = field.referenceFrom?.via;
    const parentChanged = !!current && typeof via === 'string' && Object.hasOwn(input, via) && input[via] !== current[via];
    if (typeof target !== 'string' || !target || (!Object.hasOwn(input, field.name) && !parentChanged)) continue;
    const value = Object.hasOwn(input, field.name) ? input[field.name] : current?.[field.name];
    if (value === undefined || value === null || value === '' || (current && value === current[field.name] && !parentChanged)) continue;
    const referenced = resolve(target, String(value), field);
    if (!referenced || !readable(target, referenced, field)) return Object.hasOwn(field, 'referenceFrom')
      ? `${field.name}: referenceFrom requires matching same-named tenant relations, an existing assigned target and an authorized parent`
      : `${field.name}: reference is unavailable`;
  }
  return null;
}
