/** Optional, domain-neutral lookup rules. Unconfigured entities retain ordinary CRUD. */
export type LookupPolicy = {
  identityField?: string;
  suffixLength?: number;
  fields?: readonly string[];
  priority?: { field: string; multiField?: string; values: readonly string[] };
  sort?: readonly { field: string; dir?: string }[];
  flagField?: string;
  flagLabel?: string;
  history?: { entity: string; queryField: string; countField: string; atField: string; actorField: string };
  speech?: { rules: readonly { field: string; equals: unknown; text?: string; silent?: boolean }[]; defaultText?: string };
};
const normalized = (value: unknown) => String(value ?? '').normalize('NFKC').replace(/\s+/g, '').toLocaleLowerCase();
export function normalizeLookupData(data: Record<string, unknown>, policy?: LookupPolicy): Record<string, unknown> {
  const rule = policy?.priority;
  if (!rule) return data;
  const extra = rule.multiField ? data[rule.multiField] : undefined;
  const members = (Array.isArray(extra) ? extra : String(extra ?? '').split(/[,;|]/)).map(value => String(value ?? '').trim()).filter(Boolean);
  // 多选集合一旦非空,它就是这条记录「符合哪几类」的全部答案;单值列只是它的投影。
  // 原先把已存的单值也算进候选,于是编辑时从多选里去掉「직원」后,单值列仍是上一次
  // 归一出来的「직원」,记录永远退不回优先级更低的那一类。
  const values = members.length > 0 ? members : [String(data[rule.field] ?? '').trim()];
  const selected = rule.values.find(value => values.includes(value));
  return selected ? { ...data, [rule.field]: selected } : data;
}
export function lookupRecords<T extends Record<string, unknown>>(rows: readonly T[], term: string, policy?: LookupPolicy): T[] {
  if (!policy) return [...rows];
  const query = normalized(term);
  const id = policy.identityField;
  const exact = query && id ? rows.filter(row => normalized(row[id]) === query) : [];
  const tokens = term.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const suffix = query && id && policy.suffixLength && query.length === policy.suffixLength && /^\d+$/.test(query) ? rows.filter(row => normalized(row[id]).endsWith(query)) : [];
  const matches = exact.length ? exact : suffix.length ? suffix : rows.filter(row => {
    if (!query) return true;
    const values = (policy.fields ?? Object.keys(row)).map(field => String(row[field] ?? '').toLocaleLowerCase());
    return tokens.every(token => values.some(value => value.includes(token))) || normalized(values.join('')).includes(query);
  });
  const rank = (row: T) => { const p=policy.priority; if (!p) return 0; const n=p.values.indexOf(String(normalizeLookupData(row,policy)[p.field] ?? '')); return n<0?p.values.length:n; };
  return [...matches].sort((a,b) => {
    const priority=rank(a)-rank(b); if(priority) return priority;
    for(const sort of policy.sort ?? []) { const av=a[sort.field],bv=b[sort.field]; const compare=typeof av==='boolean'||typeof bv==='boolean'?Number(Boolean(av))-Number(Boolean(bv)):String(av??'').localeCompare(String(bv??''),undefined,{numeric:true}); if(compare) return sort.dir==='desc'?-compare:compare; }
    return 0;
  });
}
