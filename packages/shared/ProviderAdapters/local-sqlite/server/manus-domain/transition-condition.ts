// Whether a state edge's own `condition` lets this record through.
//
// Split out of `repository.ts` for the reason `approval-policy.ts` and
// `state-move-authority.ts` were: that file imports the database and cannot be loaded by a
// test runner, and this decision — the one that holds a delivery behind a balance — is
// worth testing for what it decides rather than for how it reads. Everything here is a pure
// function of its arguments.
//
// Two things changed when it moved.
//
// **It compares.** The operators were `==`, `!=`, `in` and `not_in`, so a condition could
// say "the balance is exactly zero" and could not say "the discount is at most 20%" or "the
// count is below the cap". Every threshold a business actually states is an inequality, and
// an authoring turn that cannot write one writes prose instead — which is how a delivered
// clinical console shipped 「balance-gated delivery」 as a sentence in the brief and handed
// goods over on an unsettled balance. `<`, `<=`, `>` and `>=` are the missing half.
//
// **An operator it does not know now refuses out loud.** The old spelling returned `false`
// for anything unrecognised, which reads as "the condition is not met" and is
// indistinguishable, from the outside, from a condition that is genuinely not met. So an
// author who wrote `lt` instead of `<` got an edge that could never be taken, on every
// record, with the product's own refusal sentence agreeing that the record was simply not
// ready. A gate that fails closed on a typo is worse than one that fails open: it is a
// lifecycle dead end nobody can debug from the outside. Same shape as `Unsupported guard`
// beside it, and `derive` reports it a stage earlier.

export type TransitionCondition = {
  field?: string;
  operator?: string;
  value?: unknown;
};

const ORDERED = new Set(['<', '<=', '>', '>=']);
export const CONDITION_OPERATORS = ['==', '!=', 'in', 'not_in', ...ORDERED] as const;

/**
 * The number this value compares as, or `null` when it is not one.
 *
 * A stored column is not reliably typed: SQLite hands back what JSON put in, a form posts
 * `"300"`, and a payload's `value` is whatever the author typed. So `"300"` and `300` are
 * the same quantity here — this is the one place that coercion is right, because the
 * alternative is a threshold that works on records created one way and not the other.
 *
 * `''`, `null`, `undefined`, `true` and `[]` are not quantities, and `Number()` turns the
 * first four into `0` or `1` — which would make `balance <= 0` pass on a record whose
 * balance was never filled in. Rejected explicitly rather than coerced.
 */
function quantity(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The two sides of an ordered comparison, in a type they can be compared in.
 *
 * Numbers first, then strings — and strings are here for dates. A `date` column holds an
 * ISO-8601 string, whose lexical order *is* its chronological order, so `"2026-03-01" <
 * "2026-09-02"` is both what JavaScript answers and what the business means. That is the
 * whole reason string comparison is allowed at all; comparing two arbitrary labels with `<`
 * is meaningless but harmless, and refusing it would take the date case with it.
 *
 * Anything else — a number against a label, a boolean, an array, a missing value — is not
 * an ordering question, and `null` here becomes a refusal that says so rather than a
 * silent `false`.
 */
function ordered(left: unknown, right: unknown): [number, number] | [string, string] | null {
  const [a, b] = [quantity(left), quantity(right)];
  if (a !== null && b !== null) return [a, b];
  if (typeof left === 'string' && typeof right === 'string') return [left, right];
  return null;
}

export const ORDERED_OPERATORS = [...ORDERED] as const;

/**
 * Whether `left <operator> right` holds — `null` when that is not a question these two
 * values can answer.
 *
 * Exported because the same comparison is needed one relation away. `requireParentState` in
 * `record-invariants.ts` gates a child row on a *parent* column and could only ever check
 * membership in a list of values, so「交付前患者余额必须为 0」had no spelling: `condition`
 * compares but reads only the row it is on, and `requireParentState` crosses the relation
 * but only compares enumerations. The gate that a business states most often — a threshold
 * on a parent's number — fell in the gap between the two, and the delivery that dropped
 * into it handed goods over on an unsettled balance (`complex-saas-01`, D0=0.1, final
 * 0.052 — the whole score, because D0 multiplies).
 *
 * The three-valued return is the point. A `null` must not collapse into `false` at the call
 * site: `false` says "the balance is not zero yet", `null` says "there is no balance here to
 * compare", and a column that was never filled in is the second one. Coercing it would make
 * `balance <= 0` true of every record nobody had billed yet, which is the exact bug this
 * comparison exists to stop.
 */
export function orderedComparison(operator: string, left: unknown, right: unknown): boolean | null {
  if (!ORDERED.has(operator)) return null;
  const pair = ordered(left, right);
  if (!pair) return null;
  const [a, b] = pair;
  return operator === '<' ? a < b
    : operator === '<=' ? a <= b
      : operator === '>' ? a > b
        : a >= b;
}

/** Enough of a value to recognise it in a refusal, without pasting a whole record into one. */
function shown(value: unknown): string {
  if (value === undefined) return '(empty)';
  if (value === null) return 'null';
  const text = typeof value === 'string' ? value : JSON.stringify(value) ?? String(value);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
}

/**
 * Why this record does not satisfy the edge's condition, or `undefined` when it does.
 *
 * A refusal names the field, what it holds, and what was asked of it. The old sentence was
 * `Transition condition rejected` and nothing else, which tells the person at the keyboard
 * that something is wrong and not which column to go and fix — on a gate whose whole
 * purpose is to send them somewhere else first.
 */
export function conditionRefusal(
  condition: TransitionCondition,
  record: Record<string, unknown>,
): string | undefined {
  const { field, operator } = condition;
  // A condition missing either half cannot be evaluated in any direction. Refusing is the
  // old behaviour and stays: half a gate is an authoring defect, and `derive` names it.
  if (!field || !operator) {
    return 'Transition condition is incomplete: it needs both a `field` and an `operator`';
  }
  const actual = record[field];
  const { value } = condition;
  const asked = `${field} ${operator} ${shown(value)}`;

  if (operator === '==') {
    return actual === value ? undefined : `Transition condition rejected: ${field} is ${shown(actual)}, needs ${asked}`;
  }
  if (operator === '!=') {
    return actual !== value ? undefined : `Transition condition rejected: ${field} is ${shown(actual)}, needs ${asked}`;
  }
  if (operator === 'in' || operator === 'not_in') {
    if (!Array.isArray(value)) {
      return `Transition condition \`${operator}\` needs an array \`value\`, got ${shown(value)}`;
    }
    const contains = value.includes(actual);
    if (operator === 'in' ? contains : !contains) return undefined;
    return `Transition condition rejected: ${field} is ${shown(actual)}, needs ${asked}`;
  }
  if (ORDERED.has(operator)) {
    const met = orderedComparison(operator, actual, value);
    if (met === null) {
      return `Transition condition rejected: ${field} is ${shown(actual)}, `
        + `which cannot be compared with ${operator} ${shown(value)}`;
    }
    return met ? undefined : `Transition condition rejected: ${field} is ${shown(actual)}, needs ${asked}`;
  }
  return `Unsupported condition operator: ${operator}. `
    + `It is one of ${CONDITION_OPERATORS.join(', ')}`;
}
