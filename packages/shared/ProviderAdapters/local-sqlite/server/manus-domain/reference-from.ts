import type { DomainEntity, DomainField, StoredDomainRecord } from './types';

/** Only direct single-record references can transfer an existing assignment. */
export function directReferenceTarget(field: DomainField | undefined): string | undefined {
  if (!field || field.logicalType !== 'relation' || field.sourceType !== 'relation') return undefined;
  if (typeof field.relation === 'string') return field.relation || undefined;
  const relation = field.relation as { entity?: unknown; many?: unknown; multiple?: unknown } | undefined;
  return relation && Object.keys(relation).every(key => key === 'entity') && typeof relation.entity === 'string' ? relation.entity : undefined;
}

export function inheritedReferenceAllowed(options: {
  entity: DomainEntity; field: DomainField; values: Record<string, unknown>;
  target: StoredDomainRecord; tenantId?: string; tenantField?: string; tenantEntity?: string;
  subject?: StoredDomainRecord; current?: StoredDomainRecord;
  entityOf(name: string): DomainEntity;
  read(entity: string, id: string): StoredDomainRecord | undefined;
  canManage(entity: string, record: StoredDomainRecord): boolean;
}): boolean {
  const { entity, field, values, target, tenantId, tenantField, tenantEntity, subject, current } = options;
  const declaration = field.referenceFrom;
  if (!declaration || typeof declaration !== 'object' || Object.keys(declaration).some(key => key !== 'via' && key !== 'field')
    || typeof declaration.via !== 'string' || typeof declaration.field !== 'string'
    || !tenantId || !tenantField || !tenantEntity || !subject
    || subject._tenantId !== tenantId || subject[tenantField] !== tenantId) return false;
  const via = entity.fields.find(item => item.name === declaration.via);
  const parentEntity = directReferenceTarget(via), targetEntity = directReferenceTarget(field);
  if (!parentEntity || !targetEntity) return false;
  const source = options.entityOf(parentEntity).fields.find(item => item.name === declaration.field);
  if (directReferenceTarget(source) !== targetEntity) return false;
  const reference = values[declaration.via];
  if (typeof reference !== 'string' || typeof values[field.name] !== 'string' || values[field.name] !== target.id) return false;
  const parent = options.read(parentEntity, reference);
  const sameTenant = (name: string, row: Record<string, unknown>, stored: boolean) =>
    directReferenceTarget(options.entityOf(name).fields.find(item => item.name === tenantField)) === tenantEntity
    && row[tenantField] === tenantId && (!stored || row._tenantId === tenantId);
  return !!parent && parent.id === reference && parent[declaration.field] === target.id
    && sameTenant(entity.name, values, false) && (!current || sameTenant(entity.name, current, true))
    && sameTenant(parentEntity, parent, true) && sameTenant(targetEntity, target, true)
    && options.canManage(parentEntity, parent);
}
