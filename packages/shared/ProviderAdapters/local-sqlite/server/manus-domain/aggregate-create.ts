export type AggregateSpec = {
  children: { entity: string; via: string; min?: number }[];
  equalTotals?: { left: string; right: string }[];
};

export function aggregateChildren(spec: AggregateSpec, input: unknown) {
  const given = input && typeof input === 'object' && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const declared = new Set(spec.children.map(child => child.entity));
  for (const key of Object.keys(given)) if (!declared.has(key)) throw new Error(`Undeclared child entity: ${key}`);
  return spec.children.map(child => {
    const rows = given[child.entity];
    if (!Array.isArray(rows) || rows.length < (child.min ?? 1) || rows.length > 100) {
      throw new Error(`${child.entity}: ${child.min ?? 1}–100 records required`);
    }
    if (rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) throw new Error(`Invalid ${child.entity} record`);
    return { ...child, records: rows as Record<string, unknown>[] };
  });
}

export function assertAggregateTotals(spec: AggregateSpec, record: Record<string, unknown>) {
  for (const check of spec.equalTotals ?? []) {
    const left = record[check.left], right = record[check.right];
    if (left === null || left === undefined || right === null || right === undefined
      || !Number.isFinite(Number(left)) || !Number.isFinite(Number(right))
      || Math.round(Number(left) * 100) !== Math.round(Number(right) * 100)) {
      throw new Error(`${check.left} = ${check.right}: totals must match`);
    }
  }
}

export function assertAggregateVersions(
  spec: AggregateSpec,
  input: unknown,
  current: Record<string, readonly { id: string; version: number }[]>,
) {
  const versions = input && typeof input === 'object' && !Array.isArray(input)
    ? input as Record<string, unknown> : {};
  for (const child of spec.children) {
    const offered = versions[child.entity];
    if (!offered || typeof offered !== 'object' || Array.isArray(offered)) {
      throw new Error(`${child.entity}: child version snapshot required`);
    }
    const expected = offered as Record<string, unknown>;
    const rows = current[child.entity] ?? [];
    if (Object.keys(expected).length !== rows.length || rows.some(row => expected[row.id] !== row.version)) {
      throw new Error(`${child.entity}: records changed; reload before saving`);
    }
  }
}
