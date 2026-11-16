// 一条记录自己的列之间的算术 —— 人均、剩余、使用率。
//
// `rollup-fields.ts` 是这一族的第一个,它把**指过来的那些行**加起来。它的文件头顺手记下了
// 自己答不上的那一半,并且当时认为那一半不重要:
//
//   there is no field-level formula anywhere in this stack
//
// 那句话是真的,「不重要」不是。验收里的原话有三条都是它:「把人数改为 57 显示保存成功且刷新
// 持久化,但总人均仍为 197.27」(10850/57 是 190.35);以及一份家庭记账被判 0.40、权重 20% 的
// 那一项 ——「用费用与预算源值实时计算 remaining、used%、forecast 和超支状态」。三条同一个成因:
// 那一列是 `derived`,于是没有表单问它,而服务端也没有任何东西算它。
//
// 只读,从不落库,理由和 rollup 一模一样:存下来的合计在下一条明细被改动的那一刻就过期了,
// 而这套东西没有跨两次写入的事务。声明的是关系,算的时机是每一次读 —— 所以没有东西会过期。
//
// 自己解析,不 `eval`。表达式来自契约(编译期写死的一份 JSON),不来自使用者,但「来源可信」
// 从来不是把一个求值器接到字符串上的理由:一个只认标识符、数字和五个符号的解析器,写坏的
// 表达式得到的是 `null`,而不是一个运行时异常穿过每一次读。
import type { DomainField } from './types';

type Token = { kind: 'name' | 'number' | 'op' | 'paren' | 'comma'; text: string };

// 标识符、数字、运算符、括号和逗号。别的一律让整条表达式作废 —— 一个读不懂的算式给 `null`,
// 而不是猜。
//
// 比较运算符是**两字符先于一字符**:`>=` 必须整条匹配掉,否则 `>` 先赢,剩下一个 `=` 谁也
// 不认,整条表达式作废 —— 而作废是静默的(`null`),没有人会发现少了个等号。同理 `==` / `!=`。
// `!` 和 `=` 都只作为这两个双字符的一半存在:单独的 `a = b` 不是这个语言里的东西,给 `null`
// 而不是猜作者想赋值还是想比较。
const TOKEN = /\s*(?:([A-Za-z_$][A-Za-z0-9_$]*)|(\d+(?:\.\d+)?)|(>=|<=|==|!=|[+\-*/><])|([()])|(,))/y;

function tokenize(expression: string): Token[] | null {
  const tokens: Token[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < expression.length) {
    const at = TOKEN.lastIndex;
    const match = TOKEN.exec(expression);
    if (!match || match.index !== at) {
      // 尾部只剩空白是正常的结束。
      return expression.slice(at).trim() === '' ? tokens : null;
    }
    if (match[1] !== undefined) tokens.push({ kind: 'name', text: match[1] });
    else if (match[2] !== undefined) tokens.push({ kind: 'number', text: match[2] });
    else if (match[3] !== undefined) tokens.push({ kind: 'op', text: match[3] });
    else if (match[4] !== undefined) tokens.push({ kind: 'paren', text: match[4] });
    else tokens.push({ kind: 'comma', text: ',' });
  }
  return tokens;
}

// 一格里的数。表单送上来的是字符串,rollup 放回去的是数,导入进来的可能带千分位。
//
// 日期**故意**不在这里读。让 `numberOf` 认得 `'1990-05-12'` 并返回它的毫秒数,是把日期语义
// 装进了每一次取值:`budget / headcount` 在某一列恰好是日期的那一行上,会从「这一格没有值」
// 变成一个 1.6e12 量级的数,静默、正好落在 `Number.isFinite` 里、一路印到页面上。谁都不会去
// 查一列使用率为什么是天文数字。日期语义只在作者写下 `dateDiff(...)` 的地方生效 —— 见下。
function numberOf(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  const parsed = typeof raw === 'number' ? raw : Number(String(raw).replace(/[,\s]/gu, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

// 一格里的**瞬时**,毫秒。只有 `dateDiff` 的两个参数会走到这里。
//
// 两种存法都读,因为这套栈两种都写:服务端自己盖的 `createdTime` / `updatedAt` 是毫秒数字
// (`field-values.ts` 的注释记着这件事 —— `Date.parse('1788357503603')` 是 NaN),而表单和
// 导入送上来的是 `'1990-05-12'` 或者一个完整的 ISO 时刻。
//
// 日期字符串按 `Date.parse` 读:`'1990-05-12'` 是 UTC 午夜,而带时区的完整 ISO 保留自己的
// 偏移。两个日期相减因此不受服务器时区影响 —— 同一对日期在哪台机器上都是同一个天数。
function instantOf(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || typeof raw === 'boolean') return null;
  // 数字是服务端写的毫秒时间戳,不是一个要解析的日期格式。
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

// 递归下降,三层:比较一层,加减一层,乘除一层。`null` 一路向上传播 —— 缺一个操作数、
// 除以零、或者表达式本身读不懂,答案都是「这一格没有值」,而不是 0,更不是 `Infinity`。
//
// 比较是**最外**那一层(优先级最低),所以 `spent - budget > 0` 读成 `(spent - budget) > 0`,
// 而不是 `spent - (budget > 0)`。这跟每一门带这两族运算符的语言一致,也是作者写下这句话时
// 唯一想要的那个意思。
//
// 四个函数写在模块层而不是嵌在 `parse` 里面,每一个的签名都写出来。它们互相递归,而闭包里
// 的互递归让 TypeScript 的推断成环,报的是
// `TS7022: … implicitly has type 'any' … referenced directly or indirectly in its own
// initializer` —— 一条会让**生成出来的每一个产品**在自己的 `tsc` 上变红的错,而且只有真的
// 跑一次生成才看得见。新加的 `comparison` 和 `dateDiff` 的参数解析同样是模块层 + 显式签名,
// 理由一模一样。
type Parsed = { value: number | null; rest: Token[] } | null;

// `dateDiff(a, b)` 的两个参数。**参数本身是完整表达式**,走 `comparison` 而不是只认一个
// 标识符 —— 于是 `dateDiff($now, dueDate) / 365.25` 和 `dateDiff(a, b) > 30` 都成立,
// 而且没有第二份参数语法。
//
// 返回的是两个**瞬时**,不是两个数:日期语义就在这里,且只在这里。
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

// `dateDiff` 的一个参数。一个裸标识符按**日期**读(`birthDate`、`$now`);别的形状按算术读,
// 于是 `dateDiff(dueDate, joinedAt)` 和 `dateDiff($now, dueDate)` 有意义,而
// `dateDiff(a + 1, b)` 里的 `a + 1` 仍然是一个数 —— 一个毫秒偏移量。
function dateOperand(rest: Token[], record: Record<string, unknown>): Parsed {
  const head = rest[0];
  if (head?.kind === 'name' && (rest[1]?.kind === 'comma' || rest[1]?.text === ')')) {
    return { value: instantAt(head.text, record), rest: rest.slice(1) };
  }
  return comparison(rest, record);
}

// 「现在」,毫秒。
//
// `$now` 的值不能是 `Date.now()` 在每次取值时各算一遍:一次列表读会对几百行各调一次,而跨过
// 一个毫秒边界的两行会得到不同的「现在」。按天算的时候这通常看不出来,但一次读恰好跨过午夜
// 时,同一张表里两行的「已逾期天数」会差整整一天 —— 一个无法复现、只在半夜出现的差异。
//
// 于是一次读期间钉住一个瞬时:`formulaValuesFor` 在自己那一趟的入口取一次(见文件末),
// 期间所有的 `$now` 读同一个数。没有人钉的时候(直接调 `evaluateFormula`)退回到当下,
// 这样单独一句表达式仍然算得出来。
let pinnedNow: number | null = null;

function nowMilliseconds(): number {
  return pinnedNow ?? Date.now();
}

// 一个标识符作为**日期**读到的瞬时。`$now` 是这里唯一一个不来自记录的名字。
//
// 它不是一个字段名白名单:`$` 开头的标识符在这套表达式里就不是列名(列名来自契约,而契约里
// 的列名是 `[A-Za-z_]` 开头的标识符),`tokenizer` 早就收 `$` 正是为了留出这一族。
function instantAt(name: string, record: Record<string, unknown>): number | null {
  if (name === '$now') return nowMilliseconds();
  return instantOf(record[name]);
}

const FUNCTIONS = new Set(['len', 'ceil', 'floor', 'round', 'abs', 'min', 'max', 'if']);

// 一格里的文本有几个字符。按码点数,不按 UTF-16 单元:「😀」是 1 个字符,而短信计费、字数
// 上限、标题长度全都按人数的那个数数。空格、`null`、缺席都是 0 —— 一个还没写字的正文有
// 0 个字符,不是「没有值」;`len` 是这个求值器里唯一一个对缺席答 0 而不是 `null` 的地方,
// 理由正是它服务的那个表单:读的人还没开始打字时,字符数就该是 0。
function lengthOf(raw: unknown): number {
  if (raw === null || raw === undefined) return 0;
  if (Array.isArray(raw)) return raw.length;
  return Array.from(String(raw)).length;
}

// `name(args…)` 的参数表:逗号分隔的完整表达式,直到配对的 `)`。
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
    // 参数是一个字段名(或 `$now`,毫无意义但无害):读那一格的文本,不读它的数。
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
      // 条件按 1/0 读(比较运算给的就是它);`null` 的条件没有答案。只有被选中的那一支决定值,
      // 另一支算不出来不影响 —— `if(qty > 0, total / qty, 0)` 在 qty 为 0 时是 0,不是空。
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
  // `dateDiff(a, b)` —— 两个日期之间的**天数**,不是毫秒数。
  //
  // 单位是这个函数存在的全部理由。毫秒差是一个正确但没人要的数:「入职到今天 1892160000」
  // 不是任何一份验收里的话,而作者要写出「天」就得记住 86400000 这个常数并且乘对方向。
  // 天是日期算术的自然单位,而「年龄」是 `dateDiff($now, birthDate) / 365.25` —— 一次除法,
  // 在同一个求值器里,不需要第二个函数。
  //
  // 不取整:`settled` 已经在出口收六位小数,而带时刻的两个时间戳相差半天就是 0.5 天。
  // 硬取整会让「逾期 0.9 天」变成 1 或者 0,而那是一个显示决定,不是这里的决定。
  if (head.kind === 'name' && head.text === 'dateDiff' && rest[1]?.text === '(') {
    const args = dateArguments(rest.slice(2), record);
    if (!args) return null;
    const { left, right } = args;
    return {
      value: left === null || right === null ? null : (left - right) / MS_PER_DAY,
      rest: args.rest,
    };
  }
  // 函数调用:`len(text)`、`ceil/floor/round/abs(x)`、`min/max(a, b, …)`、`if(cond, a, b)`。
  //
  // 这一族存在的理由是同一条:一个能声明却算不出来的量,是页面上一个空格。实测一份短信面板:
  // 「消息编写区显示字符数、分段数和预计信用扣除详情」—— 字符数是 `len(body)`,分段数是
  // `if(len(body) <= 70, 1, ceil(len(body) / 67))`,信用等于分段数;三条都是这条记录自己的列
  // 上的算术,却没有一个能用 `+ - * /` 写出来:字符数不是数字列,取整不是四则,分支不是比较。
  // 这三条被迫写进 `business-rules.ts`,而那里算出来的值只在保存之后出现 —— 「实时显示」这
  // 一句从来没有兑现过。
  //
  // 参数是完整表达式(和 `dateDiff` 一样走 `comparison`),只有 `len` 的参数按**字段名**读:
  // 它要的是那一格的文本,而 `numberOf` 会把「你好」读成 `null`。函数名只在紧跟 `(` 时才是
  // 函数 —— 一个叫 `round` 的字段照旧是字段。读不懂的函数名整条作废(`null`),不猜。
  if (head.kind === 'name' && rest[1]?.text === '(' && FUNCTIONS.has(head.text)) {
    return callFunction(head.text, rest.slice(2), record);
  }
  // `$now` 作为一个裸标识符出现在算术里(`$now - dueDate`)读到的是毫秒时间戳 —— 它就是
  // 一个时间戳,而 `record['$now']` 永远是 undefined。有意义的单位由 `dateDiff` 给。
  if (head.kind === 'name' && head.text === '$now') {
    return { value: nowMilliseconds(), rest: rest.slice(1) };
  }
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
      // 没有分母就没有比率。`Infinity` 会一路流到页面上,变成一个自称是数的东西。
      : (operator === '/'
        ? (right.value === 0 ? null : leftValue / right.value)
        : leftValue * right.value);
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

// 比较一层,优先级最低。
//
// 布尔用 **1 / 0** 表示,不改 `evaluateFormula` 的签名。理由是签名 `number | null` 是这套
// 机制的对外契约,而它的读取方全都在拿它当数用:`period-report.ts` 对结果 `Math.round(v*100)/100`,
// `repository.ts` 把它 `Object.assign` 到行上、再作为 rollup 的**被加数**喂给 `rollupValuesFor`。
// 引进第三种值(`boolean`)要么让这些点各写一遍「如果是布尔就……」,要么让 `true` 在一次求和里
// 变成 1 —— 而后者正是 1/0 已经给的东西,只是绕了一圈。
//
// 1/0 还让布尔**继续参与算术**,而这是真的有人要的:`overBudget * penalty`、
// `(spent > budget) * (spent - budget)`(超支才计超出额)、以及把一列 0/1 做成 rollup 的
// 「超支笔数」。改签名会把这三件都变成表达不了。
//
// 显示成「是 / 否」是渲染那一侧的事(1/0 和一个 `boolean` 列在那里同样要一次映射),不是
// 求值器的决定。
//
// 一条链只比一次:`a > b > c` 在数学上没有意义,在这里读成 `(a > b) > c` 也只会是个陷阱。
// 比完一次就收,后面还剩 token 的话由 `evaluateFormula` 的 `rest.length > 0` 判整条作废。
const COMPARE = new Set(['>', '<', '>=', '<=', '==', '!=']);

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
  // 浮点噪声在比较上和在显示上是同一个问题:`0.1 + 0.2 == 0.3` 在页面上印成「否」并没有多
  // 算出什么。两边都先过 `settled`,于是相等判断和这一列印出来的数字一致。
  const a = settled(leftValue), b = settled(rightValue);
  const verdict = operator === '>' ? a > b
    : operator === '<' ? a < b
    : operator === '>=' ? a >= b
    : operator === '<=' ? a <= b
    : operator === '==' ? a === b
    : a !== b;
  return { value: verdict ? 1 : 0, rest: right.rest };
}

// 浮点噪声是一个表示问题,不是一个业务决定:`0.1 + 0.2` 在页面上印成 0.30000000000000004
// 的时候,产品并没有多算出什么。收到六位小数只去掉噪声,不去掉任何真实精度。
function settled(value: number): number {
  return Number.isInteger(value) ? value : Number(value.toFixed(6));
}

/** 一条表达式在这条记录上的值。读不懂、缺操作数、除以零 —— 三种都是 `null`。 */
export function evaluateFormula(expression: string, record: Record<string, unknown>): number | null {
  const tokens = tokenize(expression);
  if (!tokens || tokens.length === 0) return null;
  const parsed = comparison(tokens, record);
  if (!parsed || parsed.rest.length > 0 || parsed.value === null) return null;
  return Number.isFinite(parsed.value) ? settled(parsed.value) : null;
}

// 两种拼法,一条规则。
//
// 契约里这一个键有两种写法在同时使用:一句表达式(`"budget / headcount"`),和一个结构化的
// 二元运算(`{ op: "divide", left: "budget", right: "headcount" }`)。这个仓库对这种情况
// 已经有既定做法 —— 角色的两种拼法、`{defaultRole, roles}` 和裸 map、`min` 在字段上和在
// `validation` 里 —— 每一次的答案都是**两种都读**,而不是挑一种然后让另一种静默失效。
//
// 这里尤其不能挑:一个读不出来的 formula 不会报错,它给 `null`,于是那一列在页面上是一个
// 空格 —— 和这套机制存在之前一模一样。挑错了没有人会发现。
function specValue(spec: unknown, record: Record<string, unknown>): number | null {
  if (typeof spec === 'string') return evaluateFormula(spec, record);
  if (!spec || typeof spec !== 'object') return null;
  const { op, left, right } = spec as Record<string, unknown>;
  const OPS: Record<string, string> = {
    add: '+', subtract: '-', multiply: '*', divide: '/',
    // 比较的结构化拼法。两种名字都收:`greaterThan` 这一族是这个仓库里结构化载荷的写法,
    // 而符号本身(`{ op: ">" }`)是一个作者会自然写出的东西 —— 两种都读,和这个文件里
    // 「两种拼法一条规则」的既定做法一致,而不是挑一种让另一种静默变成一列空格。
    greaterThan: '>', lessThan: '<',
    greaterOrEqual: '>=', lessOrEqual: '<=',
    equals: '==', notEquals: '!=',
    '>': '>', '<': '<', '>=': '>=', '<=': '<=', '==': '==', '!=': '!=',
  };
  if (typeof op !== 'string' || typeof left !== 'string') return null;
  const rightText = typeof right === 'number' ? String(right) : (typeof right === 'string' ? right : null);
  if (rightText === null) return null;
  if (op === 'min' || op === 'max') {
    const a = evaluateFormula(left, record), b = evaluateFormula(rightText, record);
    return a === null || b === null ? null : op === 'min' ? Math.min(a, b) : Math.max(a, b);
  }
  // 结构化的那一种翻译成同一句表达式再走同一个求值器,而不是第二份算术:两份算术会在除以零
  // 或者浮点收敛上分岔,而那种分岔只会在某一列的某一行上显出来。
  if (OPS[op]) return evaluateFormula(`(${left}) ${OPS[op]} (${rightText})`, record);
  // 百分比是同一句算术加一个乘 100 —— 它有自己的名字,是因为「使用率」在请求里出现得够多,
  // 而让载荷去写 `(a) / (b) * 100` 是把一个业务概念拆成三个符号。
  if (op === 'percentOf') return evaluateFormula(`(${left}) / (${rightText}) * 100`, record);
  // 日期差同理:一样翻译成那一句 `dateDiff(a, b)` 走同一个求值器。**不加括号** —— 括号会把
  // 参数变成一个算术表达式,而 `dateOperand` 正是靠「裸标识符」来决定按日期读。
  if (op === 'dateDiff' || op === 'daysBetween') return evaluateFormula(`dateDiff(${left}, ${rightText})`, record);
  return null;
}

/**
 * 这些字段里每一条 formula 在这条记录上的值,作为一个可以 `Object.assign` 上去的对象。
 *
 * 一趟,不是依赖图:一条引用另一条 formula 的算式读到的是存储值(通常是空),于是得到 `null`。
 * 链式派生不是这个流程产出过的契约形状,而猜一个求值顺序等于让读出来的值依赖字段声明顺序。
 *
 * `$now` 在这一趟里是**一个**瞬时。这个函数被一次列表读按行调用(`repository.ts` 对
 * `published` 循环),所以钉在这里保证的是同一行里的多条 formula 一致;跨行的一致由
 * `withPinnedNow` 给,列表读那一侧用它把整趟包起来。
 */
export function formulaValuesFor(
  fields: readonly DomainField[],
  record: Record<string, unknown>,
): Record<string, number | null> {
  const outermost = pinnedNow === null;
  if (outermost) pinnedNow = Date.now();
  try {
    // 一条算式可以拿另一条算式的结果当操作数,所以这里算到不动点为止,而不是只算一趟。
    //
    // 一趟的时候,后一条读到的是 `undefined`,而 `specValue` 对读不出数的操作数正确地答
    // `null` —— 于是这一列不是错的,是**空的**,而空得毫无声响:契约里有它、页面上有那一列、
    // 每一道静态门都是绿的,格子里画一个「—」。
    //
    // 实测一份土耳其 CRM:`netTotal = lineTotal - 各项折扣`(操作数是一个 rollup)算得出
    // ₺6.160,而 `grossProfit = netTotal - costTotal` 与 `remaining = netTotal - paidTotal`
    // 两条都是 `null`。两步的算账是最常见的形状之一 —— 小计→税→合计、净额→成本→毛利、
    // 应收→已收→未收 —— 而第二步在这个栈里从来没有算出来过。
    //
    // 收敛而不是递归:每一趟把已经算出来的值并回一份工作记录,下一趟重算还没落定的那些;
    // 一趟没有任何进展就停。趟数上界是算式列的条数,所以互相引用的一对(A=B+1, B=A+1)最多
    // 多跑一趟就停下,两条都是 `null` —— 这正是一个环该有的答案,而不是一次栈溢出。
    const specs: Array<{ name: string; spec: unknown }> = [];
    for (const field of fields ?? []) {
      const spec = (field as { formula?: unknown }).formula;
      if (spec === undefined || spec === null || spec === '') continue;
      specs.push({ name: field.name, spec });
    }
    const values: Record<string, number | null> = {};
    const pending = new Map(specs.map(entry => [entry.name, entry.spec]));
    let working: Record<string, unknown> = record;
    for (let pass = 0; pass < specs.length && pending.size > 0; pass += 1) {
      let resolved = 0;
      for (const [name, spec] of [...pending]) {
        const value = specValue(spec, working);
        // `null` 可能只是「它依赖的那一条还没算」。留到下一趟,而不是就此定案。
        if (value === null) continue;
        values[name] = value;
        pending.delete(name);
        resolved += 1;
      }
      if (resolved === 0) break;
      working = { ...record, ...values };
    }
    // 到最后仍然算不出来的,照旧是 `null` —— 一条算不出来的算式是一个空格子,不是一个缺席的键。
    for (const [name, spec] of pending) values[name] = specValue(spec, working);
    return values;
  } finally {
    // `finally`,不是函数末尾一行:上面那一趟不该抛(每一种失败都是 `null`),而「不该抛」
    // 不是把一个进程级变量留在钉住状态的理由 —— 一次漏掉的解钉会让这之后**每一次**读都
    // 用那个陈旧的「现在」,而那是一个越跑越旧、无法复现的错。
    if (outermost) pinnedNow = null;
  }
}

/**
 * 把一整趟**同步**读钉在同一个「现在」上。
 *
 * 一次列表读对几百行各调一次 `formulaValuesFor`,每次各自钉一个瞬时 —— 于是恰好跨过午夜的
 * 那一趟里,前半和后半的「已逾期天数」差一天。调用方把那一趟包进来就没有这个缝:
 *
 *     const rows = withPinnedNow(() => published.map(row => ({ ...row, ...formulaValuesFor(fields, row) })));
 *
 * **同步**是这个函数的边界,不是一句免责声明。钉子是一个模块级变量,而模块级变量跨不过
 * `await`:一个 `async` 回调在第一次 `await` 时就把控制权交回去了,`finally` 立刻解钉,
 * 于是后半段的行读到的是当下 —— 看起来包了,实际没包。更糟的是同一个进程里另一次并发的读
 * 会落在这个钉住的窗口里,拿到**别人那一趟**的「现在」。
 *
 * 所以这里只接同步的 `read`,而这正好够用:上面那句 `published.map(...)` 是同步的,
 * `formulaValuesFor` 自己也是 —— 求值器里没有任何 I/O。真要跨 `await` 保持一致,该用的是
 * `AsyncLocalStorage`(每一趟一份存储,并发之间互不可见),而不是一个模块级变量;那是一个
 * 更大的改动,没有调用点在要它之前不做。
 *
 * 嵌套是安全的(内层看见已经钉住就不动它),不包也仍然正确 —— 一致性退回到「每行内部一致」,
 * 也就是 `formulaValuesFor` 自己那一层。这是新增的能力,不改任何现有调用点的行为。
 */
export function withPinnedNow<T>(read: () => T): T {
  const outermost = pinnedNow === null;
  if (outermost) pinnedNow = Date.now();
  try {
    return read();
  } finally {
    if (outermost) pinnedNow = null;
  }
}
