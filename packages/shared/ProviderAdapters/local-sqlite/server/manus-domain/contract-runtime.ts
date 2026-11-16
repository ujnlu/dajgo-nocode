import type { DomainActor, DomainPlan, DomainRecord } from './types';
import { resolveWorkflowValue } from './workflow-values';
import { publicAppUrl } from './value-template-fields';

export type DeclaredQueryResult = {
  id: string;
  label: string;
  records: DomainRecord[];
  measures: Record<string, number>;
};

type QueryDefinition = {
  id?: string;
  label?: string;
  source?: string;
  where?: string;
  sort?: Array<{ field?: string; dir?: string }>;
  measures?: Array<{ id?: string; field?: string; aggregate?: string }>;
};

function literalValue(source: string) {
  const value = source.trim();
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (value === 'null') return null;
  if (/^-?\d+(?:\.\d+)?$/u.test(value)) return Number(value);
  const stringMatch = /^(?:"([\s\S]*)"|'([\s\S]*)')$/u.exec(value);
  return stringMatch ? stringMatch[1] ?? stringMatch[2] : value;
}

function conditionClauseMatches(
  clause: string,
  record: Record<string, unknown>,
  actor?: DomainActor,
) {
  // `record.status in ["waiting", "accepted"]` / `not in [...]`: a queue page is «every row not
  // yet closed», and three terminal states cannot be said with one `!=`. `derive` accepted the
  // spelling all along (`queries[].where` is stored verbatim) and this evaluator answered `false`
  // to every row -- a customer queue that read 0 records with six active entries in the table,
  // and `smoke` filing the page as an empty state. The list literal is JSON-ish: quoted strings,
  // numbers, true/false/null, comma-separated, brackets required.
  const setMatch = /^(?:(record|user)\.)?([A-Za-z_][A-Za-z0-9_]*)\s+(not\s+in|not_in|in)\s+\[([\s\S]*)\]$/iu.exec(
    clause.trim(),
  );
  if (setMatch) {
    const [, scope, field, rawOperator, list] = setMatch;
    const actual = scope === 'user'
      ? (field === 'tenant' || field === 'tenantId' ? actor?.tenantId : actor?.[field as 'id' | 'role'])
      : record[field];
    const values = list.split(',').map(part => part.trim()).filter(part => part !== '').map(literalValue);
    const inside = values.some(value => value === actual);
    return /^in$/iu.test(rawOperator) ? inside : !inside;
  }
  // `<`, `<=`, `>`, `>=` are the ordered half. `queries[].where` is stored verbatim and read here
  // for every declared query, so 「本周完成」 written as `record.date >= "2026-08-31"` compiled,
  // passed every gate and answered 0 rows on a table with 30 -- the operator never matched the
  // regex and the clause fell to `false`. Numbers compare as numbers; anything else compares as
  // text, which is exactly right for ISO dates and wrong for nothing the contract writes.
  // `transition-condition.ts` already answers the same four operators for guards.
  const match = /^(?:(record|user)\.)?([A-Za-z_][A-Za-z0-9_]*)\s*(==|!=|<=|>=|<|>)\s*(.+)$/u.exec(
    clause.trim(),
  );
  if (!match) return false;
  const [, scope, field, operator, literal] = match;
  const read = (side: string | undefined, name: string) => (side === 'user'
    ? name === 'tenant' || name === 'tenantId'
      ? actor?.tenantId
      : actor?.[name as 'id' | 'role']
    : record[name]);
  const actual = read(scope, field);
  // The right-hand side is an actor or record reference too, when it names one.
  //
  // It used to be a literal and nothing else, so `record.tenant == user.tenantId` compared
  // the row's tenant against the *string* `"user.tenantId"` and never matched. That is not
  // an edge case: 1,059 of the 1,416 rule conditions in the 416 shipped packs are written
  // this way, and every one of them evaluated to false on every row -- so the `assignment`
  // stamps they carry never fired and the `visibility` grants beside them granted nothing.
  // The one delivered contract that noticed wrote `record.email == user.email` and shipped
  // a client who could read every other client.
  //
  // Both groups that reach this are additive -- `applyAssignments` stamps fields and
  // `visibleViewIdsForActor` adds views -- so a condition that starts matching grants what
  // the contract already said it granted. Nothing here can take access away: the read path
  // answers from the role's own grant (`repository.ts`), which does not consult a rule.
  //
  // A bare word on the right stays a literal, which is what `status == "已确认"` needs, and
  // an unquoted one that names no side keeps the behaviour it had.
  const reference = /^(record|user)\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(literal.trim());
  const expected = reference ? read(reference[1], reference[2]) : literalValue(literal);
  if (operator === '==') return actual === expected;
  if (operator === '!=') return actual !== expected;
  if (actual === undefined || actual === null || expected === undefined || expected === null) return false;
  // A stored "15" is fifteen: a numeric literal on either side compares both as numbers when the
  // other side reads as one; everything else (ISO dates, codes) compares as text.
  const numeric = (value: unknown) => (typeof value === 'number' ? value
    : typeof value === 'string' && /^-?\d+(?:\.\d+)?$/u.test(value.trim()) ? Number(value) : null);
  const left = numeric(actual); const right = numeric(expected);
  const ordered = left !== null && right !== null && (typeof actual === 'number' || typeof expected === 'number')
    ? left - right
    : String(actual).localeCompare(String(expected));
  if (operator === '<') return ordered < 0;
  if (operator === '<=') return ordered <= 0;
  if (operator === '>') return ordered > 0;
  return ordered >= 0;
}

function conditionMatches(
  condition: unknown,
  record: Record<string, unknown>,
  actor?: DomainActor,
) {
  if (condition === undefined || condition === null || condition === '') return true;
  if (condition === true || condition === false) return condition;
  if (typeof condition !== 'string') return false;
  return condition.split(/\s*\|\|\s*/u).some(disjunction =>
    disjunction.split(/\s*&&\s*/u).every(clause =>
      conditionClauseMatches(clause, record, actor),
    ),
  );
}

// The same substitutions a workflow step gets, from the same file.
//
// This was a second copy, and it had already drifted: `$now` was missing from it. An
// assignment rule setting `createdAt: "$now"` -- the ordinary way a contract stamps the
// moment a record was made -- stored the four-character string `$now` in a datetime
// column, on every record the rule fired for. Two implementations of one vocabulary is
// how that happens; there is one now.
function workflowValue(
  value: unknown,
  actor: DomainActor,
  record: Record<string, unknown>,
  subject: Record<string, unknown> | null = null,
) {
  return resolveWorkflowValue(value, { actor, record, subject, now: Date.now(), app: { publicUrl: publicAppUrl() } });
}

function numericValues(records: DomainRecord[], field: string | undefined) {
  if (!field) return [];
  return records
    .map(record => Number(record[field]))
    .filter(value => Number.isFinite(value));
}

export function executeDeclaredQuery(
  plan: DomainPlan,
  queryId: string,
  records: DomainRecord[],
  projectRecord?: (record: DomainRecord) => DomainRecord,
): DeclaredQueryResult {
  const queries = Array.isArray(plan.queries)
    ? plan.queries as Array<{ id?: string; definition?: QueryDefinition }>
    : [];
  const query = queries.find(item => item.id === queryId);
  if (!query) throw new Error(`Unknown declared query: ${queryId}`);
  const definition = query.definition ?? {};
  const filtered = records.filter(record => conditionMatches(definition.where, record));
  const sorted = [...filtered].sort((left, right) => {
    for (const item of definition.sort ?? []) {
      if (!item.field) continue;
      const leftValue = left[item.field];
      const rightValue = right[item.field];
      if (leftValue === rightValue) continue;
      const direction = item.dir === 'desc' ? -1 : 1;
      if (typeof leftValue === 'number' && typeof rightValue === 'number') {
        return (leftValue - rightValue) * direction;
      }
      // The product's own locale, not this file's. `'zh-CN'` was hard-coded here and it is
      // the collation every declared `sort` ran under -- correct for a Chinese product and
      // wrong for every other one, silently: the rows come back in *an* order, so nothing
      // fails, and a Korean vehicle console ordered 차량 번호 by Chinese rules. `undefined`
      // is the runtime's own default, which is the right answer when the plan names none.
      const collation = typeof plan.locale === 'string' && plan.locale ? plan.locale : undefined;
      return String(leftValue ?? '').localeCompare(String(rightValue ?? ''), collation) * direction;
    }
    return 0;
  });
  // Fixed query predicates/sorts use authorized internal rows. Projection precedes both
  // returned records and measures, so aggregates cannot expose unreadable operands.
  const published = projectRecord ? sorted.map(projectRecord) : sorted;
  const measures = Object.fromEntries((definition.measures ?? []).flatMap(measure => {
    if (!measure.id) return [];
    const values = numericValues(published, measure.field);
    const aggregate = measure.aggregate ?? 'sum';
    const value = aggregate === 'count'
      ? published.length
      : aggregate === 'avg'
        ? values.length > 0 ? values.reduce((sum, item) => sum + item, 0) / values.length : 0
        : aggregate === 'min'
          ? values.length > 0 ? Math.min(...values) : 0
          : aggregate === 'max'
            ? values.length > 0 ? Math.max(...values) : 0
            : values.reduce((sum, item) => sum + item, 0);
    return [[measure.id, value]];
  }));
  return {
    id: queryId,
    label: definition.label ?? queryId,
    records: published,
    measures,
  };
}

// A submitted value is "empty" for `default` when the form left the column out, blank, or
// null -- the three spellings a form and an API client produce for "nothing typed".
function submittedEmpty(value: unknown) {
  return value === undefined || value === null || (typeof value === 'string' && value.trim() === '');
}

export function applyCreatePolicyValues(
  policies: DomainPlan['policies'],
  entityName: string,
  input: Record<string, unknown>,
  actor: DomainActor,
  // The row the acting identity *is*, for `$subject.<field>`; see `WorkflowValueContext`.
  subject: Record<string, unknown> | null = null,
) {
  const result = { ...input };
  for (const policy of policies) {
    const definition = policy.definition;
    if (
      policy.group !== 'assignment'
      || definition.entity !== entityName
      || (Array.isArray(definition.roles) && !definition.roles.includes(actor.role))
      || !conditionMatches(definition.condition, result, actor)
    ) {
      continue;
    }
    const effect = definition.effect;
    if (!effect || typeof effect !== 'object' || Array.isArray(effect)) continue;
    // `set` overwrites -- a stamp (owner, tenant, the moment). `default` fills only what the
    // submission left empty -- a prefill the person may still change: a shop's own address
    // and phone on the call it makes (`$subject.address`), a 普通 urgency. The two are kept
    // apart on purpose; a stamp that could be typed over is not a stamp, and a prefill that
    // overwrote what was typed is the defect 「界面承诺可以修改，提交后却失败」 in another coat.
    const set = (effect as Record<string, unknown>).set;
    if (set && typeof set === 'object' && !Array.isArray(set)) {
      for (const [field, value] of Object.entries(set)) {
        result[field] = workflowValue(value, actor, result, subject);
      }
    }
    const defaults = (effect as Record<string, unknown>).default;
    if (defaults && typeof defaults === 'object' && !Array.isArray(defaults)) {
      for (const [field, value] of Object.entries(defaults)) {
        if (!submittedEmpty(result[field])) continue;
        const resolved = workflowValue(value, actor, result, subject);
        if (!submittedEmpty(resolved)) result[field] = resolved;
      }
    }
  }
  return result;
}

export function visibleViewIdsForActor(
  policies: DomainPlan['policies'],
  actor: DomainActor,
) {
  return policies.flatMap(policy => {
    const definition = policy.definition;
    if (
      policy.group !== 'visibility'
      || (Array.isArray(definition.roles) && !definition.roles.includes(actor.role))
      || !conditionMatches(definition.condition, {}, actor)
    ) {
      return [];
    }
    const effect = definition.effect;
    if (!effect || typeof effect !== 'object' || Array.isArray(effect)) return [];
    const values = effect as Record<string, unknown>;
    return values.visible === true && typeof values.view === 'string' ? [values.view] : [];
  });
}

// Whether a record is in a state the action declares itself available for.
//
// `showWhen: { field, values }` is on ten corpus actions and, until this, was read by
// nothing at all: not projected into the client contract, not consulted by the server. Six
// of the ten are `update_status` commands whose `stateEffects` already hide them where the
// move would be illegal, so the omission was invisible there. The other four have no state
// effect to be gated by — three `run_workflow` storage-location commands and
// `operations-backoffice`'s `convert-order`, whose whole rule is "an accepted quote" and
// which therefore rendered on every quote in the product.
//
// Absent means available: this narrows an action, it never introduces a condition the
// contract did not write. A `field` naming a column the record does not carry is treated as
// unmatched rather than ignored -- the declaration is about a value, and a record with no
// such value is not in it.
export function showWhenMatches(
  showWhen: unknown,
  record: Record<string, unknown> | null | undefined,
): boolean {
  if (!showWhen || typeof showWhen !== 'object') return true;
  const condition = showWhen as { field?: unknown; values?: unknown };
  if (typeof condition.field !== 'string' || !Array.isArray(condition.values)) return true;
  if (condition.values.length === 0) return true;
  if (!record) return true;
  return condition.values.includes(record[condition.field]);
}

/** The server's half: the sentence to refuse with, or `undefined` when the action may run. */
export function showWhenRefusal(
  showWhen: unknown,
  record: Record<string, unknown>,
): string | undefined {
  if (showWhenMatches(showWhen, record)) return undefined;
  const field = (showWhen as { field?: unknown }).field;
  const values = (showWhen as { values?: unknown[] }).values ?? [];
  return `Action is only available when ${String(field)} is ${values.join(' or ')}`;
}
