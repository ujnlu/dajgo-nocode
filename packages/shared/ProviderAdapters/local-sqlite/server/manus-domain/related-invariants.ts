import type { DomainEntity, DomainField, DomainPlan } from './types';

type Row = Record<string, unknown>;
type Lookup = (entity: string, reference: unknown) => Row | null;

export function relationEntityOf(field: DomainField | undefined): string | null {
  const relation = field?.relation;
  if (typeof relation === 'string' && relation) return relation;
  if (relation && typeof relation === 'object' && 'entity' in relation
    && typeof relation.entity === 'string') return relation.entity;
  return null;
}

/** Explicit related-record requirements, checked against the merged write, never inferred. */
export function relatedInvariantProblem(
  plan: DomainPlan,
  entity: DomainEntity,
  incoming: Row,
  lookup: Lookup,
): string | null {
  for (const policy of plan.policies ?? []) {
    const definition = policy.definition as Row | undefined;
    if (policy.kind !== 'rule' || definition?.type !== 'validation'
      || definition.entity !== entity.name) continue;
    const effect = definition.effect as Row | undefined;
    if (!effect || !Object.hasOwn(effect, 'related')) continue;
    const rule = effect.related as Row | null;
    const invalid = `Invalid related-record rule: ${policy.id}`;
    if (!rule || typeof rule !== 'object' || typeof rule.via !== 'string'
      || typeof rule.field !== 'string') return invalid;
    const targetName = relationEntityOf(entity.fields.find(field => field.name === rule.via));
    const target = plan.entities.find(item => item.name === targetName);
    const targetField = target?.fields.find(field => field.name === rule.field);
    const matchesRecord = typeof rule.matchesRecord === 'string' ? rule.matchesRecord : null;
    const literal = Object.hasOwn(rule, 'equals');
    if (!target || !targetField || literal === Boolean(matchesRecord)) return invalid;
    const message = typeof effect.message === 'string' ? effect.message : 'Related record does not meet the requirement';
    const related = lookup(target.name, incoming[rule.via]);
    if (!related) return message;
    const left = related[rule.field];
    if (literal) {
      if (left !== rule.equals) return message;
      continue;
    }
    const sourceField = entity.fields.find(field => field.name === matchesRecord);
    if (!sourceField) return invalid;
    const right = incoming[matchesRecord!];
    if (left == null || right == null || left === '' || right === '') return message;
    const leftEntity = relationEntityOf(targetField);
    const rightEntity = relationEntityOf(sourceField);
    if (leftEntity || rightEntity) {
      if (!leftEntity || leftEntity !== rightEntity) return invalid;
      const leftRow = lookup(leftEntity, left);
      const rightRow = lookup(leftEntity, right);
      if (!leftRow || !rightRow || leftRow.id !== rightRow.id) return message;
    } else if (left !== right) return message;
  }
  return null;
}
