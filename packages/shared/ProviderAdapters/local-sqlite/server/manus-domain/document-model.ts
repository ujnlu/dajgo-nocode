import type { DomainEntity, DomainPlan } from './types';

type Row = Record<string, unknown>;
type Field = { label: string; field: string; from?: 'record' | 'parent'; currency?: string };
export type DocumentSpec = {
  id: string; entity: string; label: string; kind: 'receipt' | 'label';
  // Who may fetch this layout. `reports[]` has carried the same key and the same meaning
  // since the first version; this family declared it, compiled it into the plan
  // (`domain-plan.mjs` passes `documents` through whole) and then read it nowhere -- so a
  // payload that wrote it got a receipt every role holding `read` on the entity could
  // still pull. Absent means every role that can read the record, which is the behaviour
  // every existing contract already has.
  roles?: readonly string[];
  parent?: string; fields: Field[]; summary?: Field[];
  groups?: Array<{ entity: string; via: string; reference?: 'record' | 'parent'; label: string;
    fields: Array<Field | string>; optional?: 'includeFamily'; where?: { field: string; notIn?: unknown[]; equals?: unknown } }>;
  barcode?: { field: string; from?: 'record' | 'parent' };
  pageMm?: [number, number];
  filename?: { fields: Array<{ field: string; from?: 'record' | 'parent' }> };
};
export type RecordDocument = { title: string; filename: string; fields: [string, string][]; barcode?: string; pageMm: [number, number] };
type Reader = { get(entity: string, reference: string): Row; list(entity: string): Row[] };

export function buildRecordDocument(
  plan: Pick<DomainPlan, 'entities'>,
  spec: DocumentSpec,
  id: string,
  reader: Reader,
  options: { includeFamily?: boolean } = {},
): RecordDocument {
  const entityOf = (name: string) => {
    const entity = plan.entities.find(item => item.name === name);
    if (!entity) throw new Error('Unknown document entity');
    return entity;
  };
  const targetOf = (entity: DomainEntity, field: string) => {
    const relation = entity.fields.find(item => item.name === field)?.relation;
    return typeof relation === 'string' ? relation
      : relation && typeof relation === 'object' && 'entity' in relation ? String(relation.entity) : null;
  };
  const rootEntity = entityOf(spec.entity);
  const record = reader.get(spec.entity, id);
  const parentName = spec.parent ? targetOf(rootEntity, spec.parent) : null;
  if (spec.parent && !parentName) throw new Error('Document parent must be a declared relation');
  const parentEntity = parentName ? entityOf(parentName) : rootEntity;
  const parentReference = spec.parent ? record[spec.parent] : undefined;
  // A projected-away or absent relation is not the identity string "undefined"/"null".
  // Keep the declared parent schema for validation, but no row to expose or enumerate.
  const parent = parentName ? parentReference == null || parentReference === ''
    ? {} : reader.get(parentName, String(parentReference)) : record;
  const valueOf = (entity: DomainEntity, row: Row, path: string, scalarOnly = false): unknown => {
    const parts = path.split('.');
    if (parts.length > 4) throw new Error('Document field path is too deep');
    let current: Row | undefined = row;
    let currentEntity = entity;
    for (let i = 0; i < parts.length; i++) {
      if (!currentEntity.fields.some(field => field.name === parts[i])) throw new Error('Unknown document field');
      const value: unknown = current?.[parts[i]];
      if (i === parts.length - 1) {
        if (scalarOnly && targetOf(currentEntity, parts[i])) throw new Error('Document filename must use a display field, not a relation');
        return value;
      }
      const target = targetOf(currentEntity, parts[i]);
      if (!target) throw new Error('Document path must follow declared relations');
      currentEntity = entityOf(target);
      // 关系那一头这个角色读不到（客户读自己的训练计划，版式里却写着 `client.fullName`，而客户
      // 角色对 Client 没有读授权）：那一行印空，而不是整份文档 403 —— 文档属于这条记录的读者，
      // 一个读不到的关联列不该把整张 PDF 收走。别的错误照旧抛出。
      try {
        current = value == null || value === '' ? undefined : reader.get(target, String(value));
      } catch (error) {
        if ((error as { code?: string } | null)?.code === 'FORBIDDEN') return undefined;
        throw error;
      }
    }
  };
  // `String(value)` 对一个 `datetime` 列印的是 `2026-09-08T10:20:00.000Z` —— 一份要打印出去
  // 交给对方的文件上,那不是一个日期,那是一个存储格式。屏幕上的同一列走 `FieldValue`,读者
  // 看到的是「2026/9/8 10:20」,而纸上是这一串:同一个值,两种读法,而纸这一份是带出门的那份。
  // 只在这里判形状(ISO 串或时间戳),不引客户端的格式化器:这个文件是服务端的,而且刻意
  // 只 import type。
  const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/u;
  const readableInstant = (value: string) => {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) return value;
    const iso = parsed.toISOString();
    // 秒和毫秒对一份单据没有意义,时区在 `date` 列上本来就不存在 —— 与运行时其余各处
    // (`workflow-values.ts` 的 `datetime` 管道)保持同一种写法。
    return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
  };
  const formatted = (value: unknown, currency?: string) => value == null ? ''
    : currency && typeof value === 'number' ? `${value.toFixed(2)} ${currency}`
    : typeof value === 'string' && ISO_INSTANT.test(value) ? readableInstant(value)
    : String(value);
  const fieldValue = (field: Field) => formatted(valueOf(field.from === 'parent' ? parentEntity : rootEntity,
    field.from === 'parent' ? parent : record, field.field), field.currency);
  const fields: [string, string][] = spec.fields.map(field => [field.label, fieldValue(field)]);
  for (const group of spec.groups ?? []) {
    if (group.optional && !options[group.optional]) continue;
    const source = entityOf(group.entity);
    const owner = group.reference === 'parent' ? parent : record;
    const ownerEntity = group.reference === 'parent' ? parentEntity : rootEntity;
    if (targetOf(source, group.via) !== ownerEntity.name) throw new Error('Document group relation has the wrong target');
    const references = new Set([owner.id, owner[ownerEntity.primaryField]]
      .filter(value => value != null && value !== '').map(String));
    if (!references.size) continue;
    const rows = reader.list(source.name).filter(row => {
      if (!references.has(String(row[group.via]))) return false;
      if (!group.where) return true;
      const value = row[group.where.field];
      return group.where.notIn ? !group.where.notIn.includes(value) : value === group.where.equals;
    });
    // 与下面 `summary` 和 `barcode` 两段同一条规矩,这里是第三处同形的口子:一列
    // `{label, field}` 里混进一个字符串,`field.field` 就是 `undefined`,`valueOf` 第一句
    // `path.split('.')` 抛 `Cannot read properties of undefined`,整份 PDF 500 —— 而
    // 「一列字段名」在这份契约的别处（`columns`、`filterFields`、`filename.fields` 之外的
    // 每一处）都写成裸字符串,所以这是作者最自然的写法,不是笔误。出厂的 417 个行业包一个
    // `documents[].groups` 都没有,于是这条路上没有任何一份产品替后来的作者踩过它:实测在
    // 一份微额信贷交付上,`verify` 全绿、`smoke` 的收据检查却报
    // 「服务端答 INTERNAL_SERVER_ERROR,没有可打印的内容」。
    // 裸字符串只可能是字段名,标签就取字段自己的 label —— 既不是猜,也让三处写法一致。
    const groupFields: Field[] = group.fields.flatMap(field => {
      if (typeof field === 'string') {
        const declared = source.fields.find(item => item.name === field);
        return [{ label: declared?.label || field, field }];
      }
      return field && typeof field === 'object' && typeof field.field === 'string' ? [field] : [];
    });
    for (let i = 0; i < rows.length; i++) {
      fields.push([`${group.label} ${i + 1}`, groupFields.map(field =>
        `${field.label}: ${formatted(valueOf(source, rows[i], field.field), field.currency)}`).join(' · ')]);
    }
  }
  // `summary` 是一列 `{label, field}`,不是一句话 —— 而 `summary` 这个词读起来就是一句话,
  // 于是一份交付把它写成字符串,契约编过、`verify` 全绿、`scaffold` 装好了 pdf-lib,
  // 而记录页上那个「下载 PDF」按下去是 500:`(spec.summary ?? []).map is not a function`。
  // 一个作者写错的形状不该把整个能力变成一个崩溃的按钮:读得懂的行照印,读不懂的整段跳过。
  // 说出来的那一半在 `contract-defects.mjs` 的 `documentLayoutDefects` 里,静态就报。
  const summaryRows = Array.isArray(spec.summary)
    ? (spec.summary as unknown[]).filter((field): field is Field =>
      !!field && typeof field === 'object'
      && typeof (field as Field).label === 'string' && typeof (field as Field).field === 'string')
    : [];
  fields.push(...summaryRows.map(field => [field.label, fieldValue(field)] as [string, string]));
  // 与紧邻上面 `summary` 那一段同一条规矩:一个写坏的声明该是「这一行不印」,不该是 500。
  //
  // `barcode` 最顺手的写法是把字段名直接写成字符串(`"barcode": "saleNo"`),而这里读的是
  // `spec.barcode.field` —— 于是 `valueOf` 拿到 `undefined`,第一句 `path.split('.')` 抛
  // `Cannot read properties of undefined`,整张单据 500。字符串按 `{ field }` 收下,
  // 既不是猜(它只可能是字段名),也让写法与 `summary` 一致;连字段名都说不出的形状就跳过。
  // 声明写错这件事本身由 `contract-defects` 的 documentLayoutDefects 在 verify 时报出来。
  const barcodeSpec = typeof spec.barcode === 'string'
    ? { field: spec.barcode }
    : (spec.barcode && typeof spec.barcode === 'object' && typeof spec.barcode.field === 'string'
      ? spec.barcode : null);
  const barcode = barcodeSpec ? String(valueOf(barcodeSpec.from === 'parent' ? parentEntity : rootEntity,
    barcodeSpec.from === 'parent' ? parent : record, barcodeSpec.field) ?? '') : '';
  // Configured names use only authorized scalar display fields, never internal IDs.
  // Unconfigured layouts retain their historical naming contract.
  const cleanName = (value: unknown) => typeof value !== 'string' && typeof value !== 'number' ? ''
    : String(value).normalize('NFC').replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g, '')
      .replace(/[<>:"/\\|?*]/g, '-').replace(/^[.\s-]+|[.\s-]+$/g, '');
  const nameParts = spec.filename?.fields.map(field => cleanName(valueOf(
    field.from === 'parent' ? parentEntity : rootEntity,
    field.from === 'parent' ? parent : record, field.field, true))).filter(Boolean);
  // Divide the byte budget among components so a long name cannot discard the number.
  const limitName = (value: string, bytes: number) => {
    let result = '';
    for (const character of value) {
      if (Buffer.byteLength(result + character, 'utf8') > bytes) break;
      result += character;
    }
    return result.replace(/[.\s-]+$/g, '');
  };
  const filename = nameParts ? nameParts.length
    ? nameParts.map(part => limitName(part, Math.max(0, Math.floor((180 - nameParts.length + 1) / nameParts.length)))).filter(Boolean).join('-') || 'document'
    : limitName(cleanName(spec.id), 180) || 'document'
    : `${spec.id}-${record[rootEntity.primaryField] ?? id}`;
  return { title: spec.label, filename,
    fields, ...(barcode ? { barcode } : {}), pageMm: spec.pageMm ?? [210, 297] };
}
