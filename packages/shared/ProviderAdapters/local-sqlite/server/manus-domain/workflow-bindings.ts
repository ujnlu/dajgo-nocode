import type { DomainPlan } from './types';
import { conditionRefusal, type TransitionCondition } from './transition-condition.ts';

type Row = Record<string, unknown>;
export type WorkflowBindingContext = Record<string, {
  entity: string; recordId: string; field: string; value: unknown;
}>;
// Only explicitly declared relation fields are followed, through the caller's authorized
// reader. Bindings are transient step inputs; they never become editable stored fields.
export function bindWorkflowRecord(
  plan: Pick<DomainPlan, 'entities'>, entityName: string, record: Row,
  bindings: unknown, read: (entity: string, reference: string) => Row,
  context?: WorkflowBindingContext,
): Row {
  const result = { ...record };
  if (bindings === undefined) return result;
  if (!bindings || typeof bindings !== 'object' || Array.isArray(bindings)) throw new Error('Invalid workflow bindings');
  const entity = plan.entities.find(item => item.name === entityName);
  for (const [alias, binding] of Object.entries(bindings)) {
    if (!binding || typeof binding !== 'object') throw new Error('Invalid workflow binding');
    const { via, field } = binding as { via?: string; field?: string };
    const relation = entity?.fields.find(item => item.name === via)?.relation;
    const target = typeof relation === 'string' ? relation
      : relation && typeof relation === 'object' && 'entity' in relation ? String(relation.entity) : null;
    const targetEntity = plan.entities.find(item => item.name === target);
    if (!via || !target || !field || !targetEntity?.fields.some(item => item.name === field)) {
      throw new Error('Workflow binding must follow a declared relation and field');
    }
    if (!record[via]) throw new Error(`Choose ${via} first`);
    const related = read(target, String(record[via]));
    result[alias] = related[field];
    if (context) {
      if (typeof related.id !== 'string' || !related.id) throw new Error('Workflow binding has no stable record identity');
      context[alias] = {
        entity: target, recordId: related.id, field,
        value: JSON.parse(JSON.stringify(related[field] ?? null)),
      };
    }
  }
  return result;
}

export function workflowRequirementRefusal(requirements: unknown, record: Row): string | undefined {
  if (requirements === undefined) return undefined;
  if (!Array.isArray(requirements)) return 'Workflow requirements must be an array';
  for (const requirement of requirements) {
    if (!requirement || typeof requirement !== 'object') return 'Invalid workflow requirement';
    const comparison = requirement as TransitionCondition & { valueField?: string };
    if (comparison.valueField !== undefined && (typeof comparison.valueField !== 'string' || !comparison.valueField || record[comparison.valueField] == null)) {
      return typeof requirement.message === 'string' ? requirement.message : 'Workflow comparison field is unavailable';
    }
    const refusal = conditionRefusal(comparison.valueField
      ? { ...comparison, value: record[comparison.valueField] } : comparison, record);
    if (refusal) return typeof requirement.message === 'string' ? requirement.message : refusal;
  }
}
