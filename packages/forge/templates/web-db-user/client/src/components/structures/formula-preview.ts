// 表单上的实时预览:一条 `formula` 在**还没保存**的值上算出来的数。
//
// 服务端的 `formula-fields.ts` 在每一次读的时候算派生列,于是列表、详情、导出里那一格永远是
// 对的 —— 但只在保存**之后**。表单这一侧原来只印一句「由系统自动维护」,而验收里的话是
// 「输入短信内容时,系统实时显示字符数、分段数和预计信用扣除详情」、「用费用与预算源值实时计算
// remaining、used%」:「实时」说的正是保存之前、读的人还在打字的那一刻。
//
// 这是服务端那个求值器的**同一套语法**在客户端的一份拷贝:同样的三层递归下降、同样的 1/0
// 布尔、同样的「读不懂就 `null`」、同样的一组函数。两份而不是一份,是因为 `server/` 与
// `client/` 是两棵各自打包的树,一个 vite 客户端不能 import 服务端目录里的文件。
// `tests/formula-live-preview.test.mjs` 拿同一张表达式表同时喂两边,任何一边多学一个函数而
// 另一边没有,那条测试先红 —— 这是两份拷贝之间唯一的合同,而它是可执行的。
//
// 这里不钉 `$now`:预览是一个人、一张表单、一个瞬时,没有「一趟读里几百行共用一个现在」的
// 问题。除此之外与服务端逐字对应。

type Token = { kind: 'name' | 'number' | 'op' | 'paren' | 'comma'; text: string };
type Parsed = { value: number | null; rest: Token[] } | null;

const TOKEN = /\s*(?:([A-Za-z_$][A-Za-z0-9_$]*)|(\d+(?:\.\d+)?)|(>=|<=|==|!=|[+\-*/><])|([()])|(,))/y;

function tokenize(expression: string): Token[] | null {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < expression.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(expression);
    if (!match || match.index !== at) return expression.slice(at).trim() === '' ? tokens : null;
    if (match[1] !== undefined) tokens.push({ kind: 'name', text: match[1] });
    else if (match[2] !== undefined) tokens.push({ kind: 'number', text: match[2] });
    else if (match[3] !== undefined) tokens.push({ kind: 'op', text: match[3] });
    else if (match[4] !== undefined) tokens.push({ kind: 'paren', text: match[4] });
    else tokens.push({ kind: 'comma', text: ',' });
  }
  return tokens;
}

function numberOf(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s]/gu, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

function instantOf(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  if (typeof raw === 'number') return Number.isFinite(raw) && Number.isFinite(new Date(raw).getTime()) ? raw : null;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw.trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (raw instanceof Date) {
    const parsed = raw.getTime();
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

const MS_PER_DAY = 86400000;
const FUNCTIONS = new Set(['len', 'ceil', 'floor', 'round', 'abs', 'min', 'max', 'if']);
const COMPARE = new Set(['>', '<', '>=', '<=', '==', '!=']);

function lengthOf(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  if (Array.isArray(raw)) return raw.length;
  return Array.from(String(raw)).length;
}

function settled(value: number): number {
  return Number.isInteger(value) ? value : Number(value.toFixed(6));
}

function instantAt(name: string, record: Record<string, unknown>): number | null {
  if (name === '$now') return Date.now();
  return instantOf(record[name]);
}

function dateOperand(rest: Token[], record: Record<string, unknown>): Parsed {
  const head = rest[0];
  if (head?.kind === 'name' && (rest[1]?.kind === 'comma' || rest[1]?.text === ')')) {
    return { value: instantAt(head.text, record), rest: rest.slice(1) };
  }
  return comparison(rest, record);
}

function dateArguments(
  rest: Token[],
  record: Record<string, unknown>,
): { left: number | null; right: number | null; rest: Token[] } | null {
  const left = dateOperand(rest, record);
  if (!left || left.rest[0]?.kind !== 'comma') return null;
  const right = dateOperand(left.rest.slice(1), record);
  if (!right || right.rest[0]?.text !== ')') return null;
  return { left: left.value, right: right.value, rest: right.rest.slice(1) };
}

function argumentList(
  rest: Token[],
  record: Record<string, unknown>,
): { values: (number | null)[]; rest: Token[] } | null {
  const values: (number | null)[] = [];
  let cursor = rest;
  if (cursor[0]?.text === ')') return { values, rest: cursor.slice(1) };
  for (;;) {
    const parsed = comparison(cursor, record);
    if (!parsed) return null;
    values.push(parsed.value);
    cursor = parsed.rest;
    if (cursor[0]?.kind === 'comma') { cursor = cursor.slice(1); continue; }
    if (cursor[0]?.text === ')') return { values, rest: cursor.slice(1) };
    return null;
  }
}

function callFunction(name: string, rest: Token[], record: Record<string, unknown>): Parsed {
  if (name === 'len') {
    const head = rest[0];
    if (head?.kind !== 'name' || rest[1]?.text !== ')') return null;
    return { value: lengthOf(record[head.text]), rest: rest.slice(2) };
  }
  const args = argumentList(rest, record);
  if (!args) return null;
  const { values } = args;
  const unary = (apply: (value: number) => number): Parsed => (
    values.length === 1 ? { value: values[0] === null ? null : apply(values[0]), rest: args.rest } : null
  );
  switch (name) {
    case 'ceil': return unary(Math.ceil);
    case 'floor': return unary(Math.floor);
    case 'round': return unary(Math.round);
    case 'abs': return unary(Math.abs);
    case 'min':
    case 'max': {
      if (values.length === 0) return null;
      const numbers = values.filter((value): value is number => value !== null);
      if (numbers.length !== values.length) return { value: null, rest: args.rest };
      return { value: name === 'min' ? Math.min(...numbers) : Math.max(...numbers), rest: args.rest };
    }
    case 'if': {
      if (values.length !== 3) return null;
      const [condition, whenTrue, whenFalse] = values;
      if (condition === null) return { value: null, rest: args.rest };
      return { value: condition !== 0 ? whenTrue : whenFalse, rest: args.rest };
    }
    default: return null;
  }
}

function primary(rest: Token[], record: Record<string, unknown>): Parsed {
  const head = rest[0];
  if (!head) return null;
  if (head.kind === 'paren' && head.text === '(') {
    const inner = comparison(rest.slice(1), record);
    if (!inner || inner.rest[0]?.text !== ')') return null;
    return { value: inner.value, rest: inner.rest.slice(1) };
  }
  if (head.kind === 'op' && head.text === '-') {
    const operand = primary(rest.slice(1), record);
    if (!operand) return null;
    return { value: operand.value === null ? null : -operand.value, rest: operand.rest };
  }
  if (head.kind === 'number') return { value: Number(head.text), rest: rest.slice(1) };
  if (head.kind === 'name' && head.text === 'dateDiff' && rest[1]?.text === '(') {
    const args = dateArguments(rest.slice(2), record);
    if (!args) return null;
    const { left, right } = args;
    return { value: left === null || right === null ? null : (left - right) / MS_PER_DAY, rest: args.rest };
  }
  if (head.kind === 'name' && rest[1]?.text === '(' && FUNCTIONS.has(head.text)) {
    return callFunction(head.text, rest.slice(2), record);
  }
  if (head.kind === 'name' && head.text === '$now') return { value: Date.now(), rest: rest.slice(1) };
  if (head.kind === 'name') return { value: numberOf(record[head.text]), rest: rest.slice(1) };
  return null;
}

function multiplicative(rest: Token[], record: Record<string, unknown>): Parsed {
  let left: Parsed = primary(rest, record);
  if (!left) return null;
  while (left.rest[0]?.kind === 'op' && (left.rest[0].text === '*' || left.rest[0].text === '/')) {
    const operator: string = left.rest[0].text;
    const right = primary(left.rest.slice(1), record);
    if (!right) return null;
    const leftValue: number | null = left.value;
    const value: number | null = leftValue === null || right.value === null
      ? null
      : (operator === '/' ? (right.value === 0 ? null : leftValue / right.value) : leftValue * right.value);
    left = { value, rest: right.rest };
  }
  return left;
}

function additive(rest: Token[], record: Record<string, unknown>): Parsed {
  let left: Parsed = multiplicative(rest, record);
  if (!left) return null;
  while (left.rest[0]?.kind === 'op' && (left.rest[0].text === '+' || left.rest[0].text === '-')) {
    const operator: string = left.rest[0].text;
    const right = multiplicative(left.rest.slice(1), record);
    if (!right) return null;
    const leftValue: number | null = left.value;
    const value: number | null = leftValue === null || right.value === null
      ? null
      : (operator === '+' ? leftValue + right.value : leftValue - right.value);
    left = { value, rest: right.rest };
  }
  return left;
}

function comparison(rest: Token[], record: Record<string, unknown>): Parsed {
  const left: Parsed = additive(rest, record);
  if (!left) return null;
  const head = left.rest[0];
  if (!head || head.kind !== 'op' || !COMPARE.has(head.text)) return left;
  const operator: string = head.text;
  const right = additive(left.rest.slice(1), record);
  if (!right) return null;
  const leftValue: number | null = left.value;
  const rightValue: number | null = right.value;
  if (leftValue === null || rightValue === null) return { value: null, rest: right.rest };
  const a = settled(leftValue), b = settled(rightValue);
  const verdict = operator === '>' ? a > b
    : operator === '<' ? a < b
    : operator === '>=' ? a >= b
    : operator === '<=' ? a <= b
    : operator === '==' ? a === b
    : a !== b;
  return { value: verdict ? 1 : 0, rest: right.rest };
}

/** 一条表达式在这些(未保存的)值上的数;读不懂、缺操作数、除以零都是 `null`。 */
export function evaluateFormula(expression: string, record: Record<string, unknown>): number | null {
  const tokens = tokenize(expression);
  if (!tokens || tokens.length === 0) return null;
  const parsed = comparison(tokens, record);
  if (!parsed || parsed.rest.length > 0 || parsed.value === null) return null;
  return Number.isFinite(parsed.value) ? settled(parsed.value) : null;
}

const OPS: Record<string, string> = {
  add: '+', subtract: '-', multiply: '*', divide: '/',
  greaterThan: '>', lessThan: '<', greaterOrEqual: '>=', lessOrEqual: '<=', equals: '==', notEquals: '!=',
  '>': '>', '<': '<', '>=': '>=', '<=': '<=', '==': '==', '!=': '!=',
};

/** 契约里 `formula` 的两种拼法(一句表达式 / `{ op, left, right }`)在这些值上的数。 */
export function formulaValue(spec: unknown, record: Record<string, unknown>): number | null {
  if (typeof spec === 'string') return spec.trim() === '' ? null : evaluateFormula(spec, record);
  if (!spec || typeof spec !== 'object') return null;
  const { op, left, right } = spec as Record<string, unknown>;
  if (typeof op !== 'string' || typeof left !== 'string') return null;
  const rightText = typeof right === 'number' ? String(right) : (typeof right === 'string' ? right : null);
  if (rightText === null) return null;
  if (op === 'min' || op === 'max') {
    const a = evaluateFormula(left, record), b = evaluateFormula(rightText, record);
    return a === null || b === null ? null : op === 'min' ? Math.min(a, b) : Math.max(a, b);
  }
  if (OPS[op]) return evaluateFormula(`(${left}) ${OPS[op]} (${rightText})`, record);
  if (op === 'percentOf') return evaluateFormula(`(${left}) / (${rightText}) * 100`, record);
  if (op === 'dateDiff' || op === 'daysBetween') return evaluateFormula(`dateDiff(${left}, ${rightText})`, record);
  return null;
}

/** 这个字段声明了一条表单能自己算的 formula 吗。rollup / lookup 要别的行,表单上算不出来。 */
export function hasLiveFormula(field: { readonly formula?: unknown } | null | undefined): boolean {
  const spec = field?.formula;
  if (typeof spec === 'string') return spec.trim() !== '';
  return Boolean(spec && typeof spec === 'object');
}

/**
 * 表单上这一格该印的预览。`null` 表示这条 formula 在当前值上算不出来(还没填够操作数),
 * 调用方回落到「由系统自动维护」那一句 —— 一个空格比一个错的数好。
 */
export function formulaPreview(
  field: { readonly formula?: unknown } | null | undefined,
  values: Readonly<Record<string, unknown>>,
): number | null {
  if (!hasLiveFormula(field)) return null;
  return formulaValue(field?.formula, values as Record<string, unknown>);
}

/** 预览的印法:整数原样,小数最多两位,按页面语言分组。 */
export function formatFormulaPreview(value: number, locale?: string): string {
  const lang = locale ?? (typeof document !== 'undefined' ? document.documentElement.lang : '') ?? '';
  try {
    return new Intl.NumberFormat(lang || undefined, { maximumFractionDigits: Number.isInteger(value) ? 0 : 2 }).format(value);
  } catch {
    return String(value);
  }
}
