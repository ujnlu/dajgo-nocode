// 一条记录自己内部说不通的地方,在写进去之前就拒绝。
//
// `rules.validation` 一直编译进契约、印进 brief,而**运行时一个读者都没有** ——
// `payload-help` 自己就这么写着,并且记了后果:「a delivered console declared 同日付款唯一,
// 退款不超过已付 and a PMP id format as `validation` rules and shipped a server that
// accepted all three violations」。一份医疗实验室交付把同一件事读成了 D6 的整改首条:
// 「先修复退款/供应商负债的数据完整性」。
//
// 从前的答案是「写进 `business-rules.ts`」,那是留给人手写的钩子 —— 而 nocode 是「跳过逐页
// 手写」的快路径,它从不写那个文件。于是这条路在这个流程里等于不存在:声明写得出、编译过得去、
// 服务端照收违规写入,每一道静态门都是绿的。
//
// 所以补的是**能机械执行的那一类**:同一条记录里两个字段之间的比较,或者一个字段和一个字面量
// 之间的比较。「退款不超过已付」正是这一类,而「供应商负债对账」不是(它要跨记录求和,那是
// `rollup` 的地盘)。答不上的那些照旧由 `business-rules.ts` 承担,而 `derive` 现在会把它们
// 说出来,不再静默。
//
// 语法和授权表达式同族,故意的:这套东西已经有一种 `record.<字段>` 的写法,再发明第二种只会让
// 作者猜哪里用哪个。

// 这个文件必须能被 `node --test` 直接 import —— 这里的规则正是必须被直接调用来测的那种,
// 所以拒绝在这里是**一个返回值**,抛错留给 `repository.ts`。
//
// 于是 import 只有两种写得出来的形状:`import type`,或者**带扩展名**地 import 一个同样不碰
// 数据库的纯函数邻居。不带扩展名那种(邻居里 `repository.ts` 用的那种)会让整个文件在
// `node --test` 下 `ERR_MODULE_NOT_FOUND`,实测过一次。`period-report.ts` 与
// `workflow-bindings.ts` 引 `transition-condition.ts` 走的就是带扩展名这一条。
import type { DomainEntity, DomainPlan } from './types';
// 比较语义只有一份:`quantity` 对 `''`/`null` 答「不是数量」这件事,两处必须一模一样,
// 否则同一句「余额为 0」在边上和在父记录上会给出两种答案。
import { ORDERED_OPERATORS, orderedComparison } from './transition-condition.ts';

/** `record.<字段> <比较符> record.<字段> | <数字> | "<字面量>"` —— 一条能被执行的不变量。 */
const CLAUSE =
  /^record\.([A-Za-z_][A-Za-z0-9_]*)\s*(>=|<=|==|!=|>|<)\s*(record\.([A-Za-z_][A-Za-z0-9_]*)|\$now|\$today|-?\d+(?:\.\d+)?|"[^"]*"|'[^']*')$/u;

// 合取,因为**条件必填**是这一族里最常写的一种,而它一句都写不成合取以外的形状。
//
// 「取消原因选『其他』时说明必填」在契约里就是
// `record.cancelReason == "其他" && record.cancelNote == ""` —— 两个比较,只有同时成立才该拒。
// 从前这里只按 `||` 拆,然后要求每一段都匹配 `CLAUSE`:一个带 `&&` 的表达式因此**一段都不
// 匹配**,被 `continue` 掉,不留任何痕迹。一份交付实测:选了「其他」、说明留空,HTTP 200
// 存进去了,而那条规则印在 brief 上。
//
// `&&` 绑得比 `||` 紧,和每一种语言一样:`A || B && C` 是 `A || (B && C)`。挑另一种读法会让
// 同一句话给相反的答案,而作者按哪一种写完全看不出来 —— 所以按标准优先级,不发明第三种。
function terms(refuse: string): string[][] {
  return refuse.split(/\s*\|\|\s*/u).map(term => term.split(/\s*&&\s*/u).map(clause => clause.trim()));
}

/** 每一段都要能读懂 —— 读不懂的那一整条不变量不收(而且由下面那个函数说出来)。 */
function compilable(refuse: string): boolean {
  return terms(refuse).every(term => term.length > 0 && term.every(clause => CLAUSE.test(clause)));
}

// 「现在」和「今天」。
//
// 字段对字段的日期比较本来就成立(`record.endDate < record.startDate` 是两个 ISO 串,
// 字典序就是时间序),缺的一直是和**当下**比:「预约日期不能早于今天」「有效期必须在将来」
// 这一类,契约里一个字都写不出来。
//
// 两个记号而不是一个,因为它们答的是两道题。`$today` 是当天零点,所以今天早上的预约不会被
// 判成「早于今天」;`$now` 是这一刻,用来卡「必须在将来」这种要到分钟的。只有一个的话,
// 一整类「今天还能不能办」的规则要么全放过要么全拒掉。
//
// UTC,不是服务器本地时区:同一份契约在两台机器上必须给同一个答案,而 `date` 字段存的本来
// 就是 `YYYY-MM-DD` 这种没有时区的串。
const TEMPORAL = new Set(['$now', '$today']);

function temporalValue(token: string, at: number): number {
  if (token === '$now') return at;
  const day = new Date(at);
  return Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
}

export type RecordInvariant = { entity: string; refuse: string; message: string };

/**
 * 契约里所有能被执行的记录不变量。
 *
 * 只收 `effect.refuse` 写成上面那种形状的。`condition` 里的散文一句都不收 —— 一个执行不了的
 * 句子被当成执行得了的,比它压根不存在更糟。
 */
export function recordInvariantsOf(plan: DomainPlan): RecordInvariant[] {
  const found: RecordInvariant[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation') continue;
    const entity = definition.entity;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const refuse = effect?.refuse;
    if (typeof entity !== 'string' || typeof refuse !== 'string') continue;
    if (!compilable(refuse)) continue;
    const message = typeof effect?.message === 'string' && effect.message
      ? effect.message
      : String(definition.statement ?? definition.condition ?? refuse);
    found.push({ entity, refuse, message });
  }
  return found;
}

/**
 * 声明了 `effect.refuse` 而这里读不懂的那些 —— 编译不出代码的不变量,要能被点出来。
 *
 * 这个文件的头注释写着「一个执行不了的句子被当成执行得了的,比它压根不存在更糟」,而
 * `recordInvariantsOf` 从前对读不懂的表达式就是静默 `continue`。两者是同一件事的两面:一条
 * 声明得出、编译过得去、运行时零读者的规则,和一条根本没写的规则从外面看一模一样 —— 而前者
 * 印在 brief 上,读的人以为它在跑。一份交付因此把三条 `validation` 规则全当成生效的发了出去。
 *
 * 只报**写了 `refuse` 单比较却读不懂**的那些。`effect.total` / `effect.unique` /
 * `effect.related` 各有自己的编译器(它们的 `refuse` 只写右半边,本来就不该匹配 `CLAUSE`),
 * 把它们一起报出来会让这张单子在每一个产品上都是满的,而一张永远满的单子没人读第二遍。
 */
export function uncompilableInvariantsOf(plan: DomainPlan): RecordInvariant[] {
  const found: RecordInvariant[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation') continue;
    const entity = definition.entity;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const refuse = effect?.refuse;
    if (typeof entity !== 'string' || typeof refuse !== 'string' || !refuse.trim()) continue;
    // 另一族规则的右半边表达式,由那一族自己编译。
    if (effect && (Object.hasOwn(effect, 'total') || Object.hasOwn(effect, 'unique')
      || Object.hasOwn(effect, 'related'))) continue;
    if (compilable(refuse)) continue;
    found.push({
      entity,
      refuse,
      message: typeof effect?.message === 'string' ? effect.message : String(definition.statement ?? refuse),
    });
  }
  return found;
}

/** 一边的值,取到数字或字符串;取不到就是 `undefined`,而那让整条子句落空。 */
function operand(side: string, record: Record<string, unknown>): unknown {
  const named = /^record\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(side.trim());
  if (named) return record[named[1]];
  const literal = /^["'](.*)["']$/u.exec(side.trim());
  if (literal) return literal[1];
  const numeric = Number(side.trim());
  return Number.isFinite(numeric) ? numeric : undefined;
}

/**
 * 这条不变量在这条记录上成不成立 —— `true` 表示**该拒绝**。
 *
 * 任何一边取不到值就是 `false`:一条只写了一半的记录(部分更新、可选字段没填)不该因为
 * 「比不出来」被拒。校验的是写得出来的那些,不是写不出来的那些。
 */
export function refuses(
  refuse: string,
  record: Record<string, unknown>,
  at: number = Date.now(),
): boolean {
  // `||` 之间任一段成立就拒;一段之内的 `&&` 要全部成立。合取里有一个子句「比不出来」,
  // 整段就不成立 —— 而那正是条件必填要的语义:条件那一半没送来的时候不该拒。
  return terms(refuse).some(term => term.length > 0 && term.every(clause => holds(clause, record, at)));
}

/** 一个子句在这条记录上成不成立。读不懂、或者任一边取不到值,都是 `false`。 */
function holds(clause: string, record: Record<string, unknown>, at: number): boolean {
  const match = CLAUSE.exec(clause.trim());
  if (!match) return false;
  // 一边是时间记号时,两边都按时间解析 —— 而且**只在**这时候。一个纯数字字段
  // (`Date.parse('2026')` 也成功)不该因为长得像年份就被当成日期,所以这条路由记号打开,
  // 不由值的形状打开。
  if (TEMPORAL.has(match[3])) {
    const left = Date.parse(String(record[match[1]] ?? ''));
    if (!Number.isFinite(left)) return false;
    return compare(match[2], left, temporalValue(match[3], at));
  }
  const left = operand(`record.${match[1]}`, record);
  const right = operand(match[3], record);
  if (left === undefined || left === null || right === undefined || right === null) return false;
  const bothNumeric = typeof left !== 'string' || typeof right !== 'string';
  const a = bothNumeric ? Number(left) : String(left);
  const b = bothNumeric ? Number(right) : String(right);
  if (typeof a === 'number' && !Number.isFinite(a)) return false;
  if (typeof b === 'number' && !Number.isFinite(b)) return false;
  return compare(match[2], a, b);
}

/** 一个比较符,两个已经同类的值。抽出来是因为时间那条路和上面这条路要用同一份语义。 */
function compare(operator: string, a: number | string, b: number | string): boolean {
  switch (operator) {
    case '>': return a > b;
    case '>=': return a >= b;
    case '<': return a < b;
    case '<=': return a <= b;
    case '==': return a === b;
    case '!=': return a !== b;
    default: return false;
  }
}

/**
 * 整条记录过一遍这个实体的不变量,返回第一条说不通的那句话,没有就是 `null`。
 *
 * 第一条就停,理由和 `assertFieldValues` 一样:一次只指一个地方,读的人才知道先改哪里。
 *
 * `merged` 是**写完之后这条记录会长的样子** —— 更新时是旧行叠上这次的改动。只看这次送来的
 * 字段是不够的:「退款不超过已付」里的已付可能一个字都没改,而它正是要比的那一边。
 */
export function recordInvariantProblem(
  plan: DomainPlan,
  entity: DomainEntity,
  merged: Record<string, unknown>,
): string | null {
  for (const invariant of recordInvariantsOf(plan)) {
    if (invariant.entity !== entity.name) continue;
    if (refuses(invariant.refuse, merged)) return invariant.message;
  }
  return null;
}

// ---------------------------------------------------------------------------------------
// 跨记录的那两类。
//
// 上面那一半只问一条记录自己内部说不说得通,而 D6 的整改首条要的是另一半:「先修复退款/供应商
// 负债的数据完整性」。一笔退款单独看永远合法 -- 不合法的是它和**别的行**放在一起之后的样子:
// 已经退掉的加上这一笔超过了订单金额,或者同一天同一位患者已经有一笔付款了。
//
// 语料里这两种形状都是现成的:`rollup` 已经会算「子行的合计」(360 对父子关系,142 个包),
// 而它只算不判。这里补的是判,并且刻意用 `rollup` 同一套词(`via`/`field`/`aggregate`),
// 因为作者读过那一个就懂这一个。
//
// 仍然是纯函数:行由 `repository.ts` 喂进来,和 `rollupValuesFor` 同一个分工。这个文件一个
// 运行时依赖都不能有(见文件头)。

export type UniqueConstraint = { entity: string; fields: string[]; message: string };

// 一个实体自己的标识列 —— 编号、代码、工号、条码。
//
// 这道合成是因为量出来了一件事:**417 份出厂包和 49 份真实 payload,声明过唯一性约束的是 0 份。**
// 而运行时这一头一直是好的(`uniqueConflict` 逐条比、更新时排除自己、空值不判重),它只是从来
// 没被声明过。于是每一份交付都接受重复的门店代码、重复的客户建档、重复的归档单:
//
//  - 一份清关系统的 D0.1 逐字是「两条完全相同的 BC-EVAL-R1-CSV-001 在一次批量导入中均被创建
//    并可 readback」,D0.4 是「已有归档,老板确认仍返回成功并又创建一个 OrderArchive」。那份
//    交付的 D0 门算下来是 0.3 —— 乘在**总分**上。
//  - 一份收银系统的 D5.9 是「已有 EVAL-A-0910 后再次提交相同门店代码,服务端返回 200 并持久化」。
//
// 为什么是合成而不是一道 precheck:一条 417/417 全中的 precheck 不是检查,是默认值没写。
//
// 判据只认「**这个实体自己的**标识列」,四条都是为了不误伤:
//  - 名字以标识词结尾(`code`/`编码`/`编号`/`sku`/`serial`/`工号`/`卡号`/`barcode`/`no`/`number`)。
//    `name`、`title`、`guestName` 这类不算 —— 两位都叫张伟的客人必须都存得进来,把人名判成
//    唯一是比重复更严重的缺陷。1470 个实体里 933 个的 primaryField 正是这一类,一个都不动。
//  - **裸的**标识词只有意思说得清的那几个算(`code`、`编号`、`sku`……)。裸的 `number` 和 `no`
//    不算:那两个词单独出现时说的是「一个数」,不是「一个编号」。这不是推测 —— 既有的
//    `document-filename-permissions` 里 `Receipt` 和 `Parcel` 就有一列叫 `number`,合成的
//    第一版把它判成唯一,那 14 条测试当场全红。
//  - 带词干时,词干必须和实体名有交集(`FreightBooking.bookingNo`、`DiningTable.tableNo`)。
//    这一条把**指着别人的**和**大家共用的**一起挡在外面:`Order.tableNo` 是那张桌子的编号,
//    同一张桌子当然出现在很多张单上;`Invoice.poNumber` 是客户的采购单号,一个采购单可以开多张
//    发票;`Order.promoCode` 是一个活动码,本来就该很多张单共用。三种被判重都是把正常业务锁死。
//  - 关系列不算(它存的是别人的 id,由外键那一头管)。
//
// 空值不判重那一条在 `uniqueKey` 里已经有了,所以一个可选的 `licenseNo` 留空多少行都行。
//
// 用「最长后缀」而不是一条正则:`/(code|...|barcode)$/` 的 `exec` 取的是**最左**的匹配,于是
// `barcode` 会先在里面的 `code` 上命中,词干变成 `bar`,一列条码反而被判成不是标识。
const IDENTIFIER_TOKENS = ['barcode', 'number', 'serial', 'code', 'sku', 'no', '编码', '编号', '工号', '卡号'];
// 裸着出现就说得清是一个标识的那几个。`number` 和 `no` 不在里面 —— 见上面第二条。
const STANDALONE_TOKENS = new Set(['barcode', 'serial', 'code', 'sku', '编码', '编号', '工号', '卡号']);

function identifierSuffixOf(name: string): string | null {
  const lower = name.toLowerCase();
  let longest: string | null = null;
  for (const token of IDENTIFIER_TOKENS) {
    if (!lower.endsWith(token)) continue;
    if (longest === null || token.length > longest.length) longest = token;
  }
  return longest;
}

function nameWords(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/gu, '$1 $2')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(part => part !== '')
    .map(part => part.toLowerCase());
}

/** 这一列是不是「这个实体自己的标识」。判据和四条边界写在 `IDENTIFIER_TOKENS` 上面。 */
export function isOwnIdentifierField(entityName: string, field: {
  readonly name?: unknown; readonly sourceType?: unknown; readonly relation?: unknown;
}): boolean {
  const name = typeof field.name === 'string' ? field.name : '';
  if (name === '') return false;
  if (field.sourceType === 'relation' || field.relation) return false;
  const suffix = identifierSuffixOf(name);
  if (suffix === null) return false;
  const stem = name.slice(0, name.length - suffix.length).replace(/[^\p{L}\p{N}]+$/u, '');
  if (stem === '') return STANDALONE_TOKENS.has(suffix);
  // `serialNo`、`编号No` —— 词干本身就是一个标识词,不必再和实体名对。
  if (STANDALONE_TOKENS.has(stem.toLowerCase())) return true;
  const entityWords = new Set(nameWords(entityName));
  return nameWords(stem).some(word => entityWords.has(word));
}

/**
 * 「这几列的组合在整张表里只能出现一次」。
 *
 * `effect.unique` 是一个字段名数组。空数组不收 -- 一条对每一行都成立的唯一性约束会把整张表
 * 锁成一行,而那不可能是任何人的意思。
 *
 * 声明过的排在合成的前面,而且同一个 `实体 + 列` 只留一条:作者写下的那一条带着他自己的话
 * (`effect.message`),那句话比默认句子对读者有用得多。
 */
export function uniqueConstraintsOf(plan: DomainPlan): UniqueConstraint[] {
  const found: UniqueConstraint[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation' || typeof definition.entity !== 'string') continue;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const fields = effect?.unique;
    if (!Array.isArray(fields) || fields.length === 0) continue;
    if (!fields.every(field => typeof field === 'string' && field)) continue;
    found.push({
      entity: definition.entity,
      fields: fields as string[],
      message: typeof effect?.message === 'string' && effect.message
        ? effect.message
        : `${(fields as string[]).join(' + ')} already exists`,
    });
  }
  const taken = new Set(found.map(item => `${item.entity}\u0000${item.fields.join('\u0000')}`));
  for (const entity of plan.entities ?? []) {
    const entityName = typeof entity.name === 'string' ? entity.name : '';
    if (entityName === '') continue;
    for (const field of entity.fields ?? []) {
      if (!isOwnIdentifierField(entityName, field)) continue;
      const fieldName = String((field as { name?: unknown }).name);
      const key = `${entityName}\u0000${fieldName}`;
      if (taken.has(key)) continue;
      taken.add(key);
      found.push({
        entity: entityName,
        fields: [fieldName],
        message: `${fieldName} already exists`,
      });
    }
  }
  return found;
}

/** 这几列在这条记录上的取值,拼成一个可比较的键。任何一列缺值就是 `null` -- 比不出来不判重。 */
function uniqueKey(fields: readonly string[], record: Record<string, unknown>): string | null {
  const parts: string[] = [];
  for (const field of fields) {
    const value = record[field];
    // 空值不参与判重:两条都还没填这一列的记录不是「重复」,而把它们判成重复会让第二条永远
    // 存不进去。这是唯一性约束在每一个数据库里的既定语义。
    if (value === undefined || value === null || value === '') return null;
    parts.push(typeof value === 'string' ? value : JSON.stringify(value));
  }
  return parts.join(' ');
}

/**
 * 这条记录和已有的哪一行撞了 -- 撞了返回那句话,没撞返回 `null`。
 *
 * `selfId` 是更新时这条记录自己的 id,拿来把自己排除掉:一次不改这几列的更新不该撞上自己。
 */
export function uniqueConflict(
  constraint: UniqueConstraint,
  incoming: Record<string, unknown>,
  siblings: readonly Record<string, unknown>[],
  selfId?: string | null,
): string | null {
  const key = uniqueKey(constraint.fields, incoming);
  if (key === null) return null;
  const clash = siblings.some(row => {
    if (selfId != null && String(row.id ?? '') === String(selfId)) return false;
    return uniqueKey(constraint.fields, row) === key;
  });
  return clash ? constraint.message : null;
}

export type TotalConstraint = {
  entity: string;
  /** 本实体指向父记录的关系字段。和 `rollup.via` 是同一个意思。 */
  via: string;
  /** 被合计的本实体列。`count` 时省略。 */
  field?: string;
  aggregate: 'sum' | 'count';
  operator: '>' | '>=' | '<' | '<=';
  /** 右边:父记录的某一列,或一个数字。 */
  against: { parentField: string } | { literal: number };
  message: string;
};

const TOTAL_COMPARISON = /^(>=|<=|>|<)\s*(parent\.([A-Za-z_][A-Za-z0-9_]*)|-?\d+(?:\.\d+)?)$/u;

/**
 * 「这些子行的合计,和父记录的某一列比」。
 *
 * `{ effect: { total: { via, field, aggregate }, refuse: "> parent.totalAmount", message } }`
 *
 * `refuse` 在这里只写右半边,因为左边永远是那个合计 -- 写成完整表达式会让作者以为左边可以
 * 换,而它不能。
 */
export function totalConstraintsOf(plan: DomainPlan): TotalConstraint[] {
  const found: TotalConstraint[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation' || typeof definition.entity !== 'string') continue;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const total = effect?.total as Record<string, unknown> | undefined;
    if (!total || typeof total.via !== 'string' || !total.via) continue;
    const aggregate = total.aggregate === 'count' ? 'count' : 'sum';
    if (aggregate === 'sum' && (typeof total.field !== 'string' || !total.field)) continue;
    const match = typeof effect?.refuse === 'string'
      ? TOTAL_COMPARISON.exec(effect.refuse.trim())
      : null;
    if (!match) continue;
    found.push({
      entity: definition.entity,
      via: total.via,
      ...(aggregate === 'sum' ? { field: total.field as string } : {}),
      aggregate,
      operator: match[1] as TotalConstraint['operator'],
      against: match[3] ? { parentField: match[3] } : { literal: Number(match[2]) },
      message: typeof effect?.message === 'string' && effect.message
        ? effect.message
        : `${definition.entity} total ${effect?.refuse}`,
    });
  }
  return found;
}

/** 一列值的合计,非数值一律跳过 -- 一个空的或写坏的格子不该把整个合计变成 NaN。 */
function totalOf(constraint: TotalConstraint, rows: readonly Record<string, unknown>[]): number {
  if (constraint.aggregate === 'count') return rows.length;
  return rows.reduce((sum, row) => {
    const value = Number(row[constraint.field as string]);
    return Number.isFinite(value) ? sum + value : sum;
  }, 0);
}

/**
 * 加上这一次写入之后,这一族子行的合计还站不站得住 -- 站不住返回那句话。
 *
 * `siblings` 是这个实体的全部行(由调用方读一次),这里自己按 `via` 筛出同一个父下面的;
 * `selfId` 让更新时把旧的那一行换掉而不是加两遍。
 *
 * 父记录取不到、关系没填、或要比的那一列不是数,一律放行:这些是「比不出来」,不是「不合法」。
 */
export function totalConflict(
  constraint: TotalConstraint,
  incoming: Record<string, unknown>,
  siblings: readonly Record<string, unknown>[],
  parentOf: (reference: unknown) => Record<string, unknown> | null,
  selfId?: string | null,
): string | null {
  const reference = incoming[constraint.via];
  if (reference === undefined || reference === null || reference === '') return null;
  const family = siblings.filter(row => {
    if (selfId != null && String(row.id ?? '') === String(selfId)) return false;
    return String(row[constraint.via] ?? '') === String(reference);
  });
  const total = totalOf(constraint, [...family, incoming]);
  let limit: number;
  if ('literal' in constraint.against) {
    limit = constraint.against.literal;
  } else {
    const parent = parentOf(reference);
    if (!parent) return null;
    const value = Number(parent[constraint.against.parentField]);
    if (!Number.isFinite(value)) return null;
    limit = value;
  }
  const breaks = constraint.operator === '>' ? total > limit
    : constraint.operator === '>=' ? total >= limit
      : constraint.operator === '<' ? total < limit
        : total <= limit;
  return breaks ? constraint.message : null;
}

// ---------------------------------------------------------------------------------------
// 声明式的那三种。
//
// 上面五个编译器已经覆盖了「一条记录自己」和「一族子行的合计」,而实测告诉我们缺的是别的三句话。
// round-32 NightPOS:五条**手写**进 `business-rules.ts` 的服务端规则把 Final 从 0.6449 抬到
// 0.7468(D1 0.7786→0.8357、D6 0.70→0.9625)。同一批 14 份交付里,9 份的 `business-rules.ts`
// 与模板逐字节相同 —— 也就是绝大多数产品一条服务端规则都没有,那 0.10 分从来没被拿到过。
//
// 不是作者不想写。nocode 是「跳过逐页手写」的快路径,它从不写那个文件;而那一轮手写的代价是
// 两次 `indexOf` 锚点把 `business-rules.ts` 切乱(模板的文档注释里有同形的示例声明,锚点必须
// 用 `lastIndexOf`)。一条要付这个代价的规则,在批量生成里等于不存在。
//
// 所以补的是那五条手写规则里**重复出现的三个形状**,而且都能只靠契约里已经有的东西(一个关系、
// 一个状态字段、两个日期列)机械地判出来:
//   - `requireParentState` —— 父记录的状态不允许时,子记录不许建。门店停业时不能开台。
//   - `freezeAfter`        —— 记录进了某几个状态之后,某几列不许再改。已结账订单的金额与快照。
//   - `noOverlap`          —— 同一个主体身上,两段时间不许相交。同一员工的已发布班次。
//
// 后来补的第四种是第一种的**镜像那一半** —— 那三种都是「别的东西挡这条记录」,而它是
// 「这条记录自己缺东西」:
//   - `requireChildren`    —— 子行一条都没有的父记录不许往前走。没有商品的销售不能交付。
//
// 仍旧是纯函数:行由 `repository.ts` 喂进来,和 `uniqueConflict` / `totalConflict` 同一个分工,
// 这个文件一个运行时依赖都不能有(见文件头)。

/** 一个值取成毫秒时刻。取不到就是 `null`,而那让整条判断落空(「比不出来」不是「不合法」)。 */
function instant(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const raw = String(value).trim();
  // 纯数字串是一个 epoch,不是一个日期格式 —— `Date.parse('1788357503603')` 是 NaN。
  // 同一句话已经写在 `field-values.ts` 里,两边读的是同一种存法。
  if (/^\d{10,}$/u.test(raw)) return Number(raw);
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : null;
}

/** 两个值算不算「同一个」。空当空看,其余按字符串比 —— 关系列存 id 还是标识串由来历决定。 */
function sameValue(left: unknown, right: unknown): boolean {
  const empty = (value: unknown) => value === undefined || value === null || value === '';
  if (empty(left) || empty(right)) return empty(left) && empty(right);
  return String(left) === String(right);
}

/** `values` 里有没有这个值。声明里的值一律按字符串比,因为选项值在契约里就是字符串。 */
function listedIn(values: readonly unknown[], value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false;
  return values.some(candidate => String(candidate) === String(value));
}

export type ParentStateRequirement = {
  entity: string;
  /** 本实体指向父记录的关系字段。和 `rollup.via` / `total.via` 是同一个意思。 */
  via: string;
  /** 父记录上要读的那一列。 */
  field: string;
  /** 这一列取这些值时才放行。比较形态(`operator`)下为空。 */
  values: unknown[];
  /**
   * 比较形态:这一列和 `value` 满足 `operator` 时才放行。只收 `<` `<=` `>` `>=`,
   * 因为 `values` 已经是 `in`,单元素 `values` 已经是 `==`。缺的从来只是不等号那一半。
   *
   * 「交付前患者余额必须为 0」在这两族之外:`condition` 会比较但只读自己那一行,
   * 这一族跨得过关系但只比枚举。一句业务最常说的门 —— 父记录某个**数**的阈值 ——
   * 正好掉在缝里,而掉进去的那一份在余额未结时把货交了出去
   * (`complex-saas-01`,D0=0.1,final 0.052 —— D0 是乘数,扣的是全部)。
   */
  operator?: string;
  value?: unknown;
  /**
   * 推进状态时要不要**再**问一次父记录。默认 `false` —— 只在建记录那一次问。
   *
   * 默认值是被一份 PRD 判出来的:「门店临时停业:禁止新开台,**允许处理已存在的未结事项**」。
   * 「已结账」是订单生命周期里的后继状态,所以只要推进时也问,停业就把已经开着的单子锁死在
   * 营业中,而那正是这条业务规则明说要允许的那一半。守卫说的是「开台」,不是「这张台从此
   * 不许收尾」。
   *
   * 想要「推进时也必须满足」的产品显式写 `onAdvance: true`(例:出库单只有仓库在营业时才能
   * 确认发出)。写了它就要连带把过渡态列进 `values`,否则同一条规则会把自己的收尾路径挡掉。
   */
  onAdvance: boolean;
  message: string;
};

/**
 * 「父记录不在这几个状态里,这条子记录就不许写」。
 *
 * `{ effect: { requireParentState: { via: "store", field: "status", values: ["营业中"] }, message } }`
 *
 * 比较形态写 `operator` + `value` 而不是 `values`:
 *
 * `{ effect: { requireParentState: { via: "patient", field: "balance", operator: "<=", value: 0 }, message } }`
 *
 * 和 `effect.related` 是近亲,刻意分开:`related` 的 `equals` 只比一个字面量,而这一族的业务
 * 原话几乎总是**一组**允许值(「营业中或高峰限流都能开台,停业和盘点不行」)。把它塞进
 * `related` 要么发明第二个键,要么逼作者写三条规则说同一句话。
 */
export function parentStateRequirementsOf(plan: DomainPlan): ParentStateRequirement[] {
  const found: ParentStateRequirement[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation' || typeof definition.entity !== 'string') continue;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const rule = effect?.requireParentState as Record<string, unknown> | undefined;
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) continue;
    if (typeof rule.via !== 'string' || !rule.via) continue;
    if (typeof rule.field !== 'string' || !rule.field) continue;
    const comparing = typeof rule.operator === 'string'
      && (ORDERED_OPERATORS as readonly string[]).includes(rule.operator)
      && rule.value !== undefined;
    // 空的允许集会把这个实体锁死 —— 一条对每一行都成立的拒绝不可能是任何人的意思,
    // 和 `uniqueConstraintsOf` 拒绝空数组是同一个理由。比较形态自带判据,不需要 `values`。
    if (!comparing && (!Array.isArray(rule.values) || rule.values.length === 0)) continue;
    const values = comparing ? [] : rule.values as unknown[];
    found.push({
      entity: definition.entity,
      via: rule.via,
      field: rule.field,
      values,
      ...(comparing ? { operator: rule.operator as string, value: rule.value } : {}),
      onAdvance: rule.onAdvance === true,
      message: typeof effect?.message === 'string' && effect.message
        ? effect.message
        : comparing
          ? `${rule.via}.${rule.field} must be ${rule.operator} ${String(rule.value)}`
          : `${rule.via}.${rule.field} must be one of ${(rule.values as unknown[]).join(' / ')}`,
    });
  }
  return found;
}

/**
 * 父记录的状态挡不挡这次写入 —— 挡就返回那句话。
 *
 * 关系没填、父记录找不到:一律放行。这两种是「比不出来」,而把它们判成拒绝会让播种和导入在
 * 一条关系还没解析出来的时刻整批失败 —— 关系列存的是行 id 还是标识串由这条记录的来历决定
 * (播种器写标识串,表单的 Select 写行 id),解析那一步在调用方,这里不重做也不猜。
 *
 * 父记录**找到了**而那一列是空的,则拒:「门店在营业」是一句要被肯定的话,空不是肯定。
 * 比较形态走的是同一条判断:`orderedComparison` 对空值答 `null`,而 `null` 在这里是拒 ——
 * 否则「余额 <= 0」会对每一张还没记过账的单子成立,恰好是这道门要拦的那件事。
 */
export function parentStateProblem(
  requirement: ParentStateRequirement,
  incoming: Record<string, unknown>,
  parentOf: (reference: unknown) => Record<string, unknown> | null,
): string | null {
  const reference = incoming[requirement.via];
  if (reference === undefined || reference === null || reference === '') return null;
  const parent = parentOf(reference);
  if (!parent) return null;
  const actual = parent[requirement.field];
  if (requirement.operator !== undefined) {
    return orderedComparison(requirement.operator, actual, requirement.value) === true
      ? null
      : requirement.message;
  }
  return listedIn(requirement.values, actual) ? null : requirement.message;
}

export type FreezeConstraint = {
  entity: string;
  /** 记录**写之前**处在这几个状态里,就冻结。 */
  states: unknown[];
  /** 冻结的是这几列。 */
  fields: string[];
  /** 读哪一列的状态。缺省是实体自己的 `stateField`。 */
  field?: string;
  message: string;
};

/**
 * 「进了这几个状态之后,这几列不许再改」。
 *
 * `{ effect: { freezeAfter: { states: ["已结账"], fields: ["total", "items"] }, message } }`
 *
 * 判据读的是**写之前**那一行的状态,不是合并之后的。这不是实现细节:结账那一次写入本身就是
 * 「把状态推到已结账,同时把金额定死」,读合并之后的行会让这条规则拒掉它自己要保护的那一次
 * 落账 —— 冻的是结账**之后**的编辑,不是结账本身。
 */
export function freezeConstraintsOf(plan: DomainPlan): FreezeConstraint[] {
  const found: FreezeConstraint[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation' || typeof definition.entity !== 'string') continue;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const rule = effect?.freezeAfter as Record<string, unknown> | undefined;
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) continue;
    if (!Array.isArray(rule.states) || rule.states.length === 0) continue;
    if (!Array.isArray(rule.fields) || rule.fields.length === 0) continue;
    if (!rule.fields.every(name => typeof name === 'string' && name)) continue;
    found.push({
      entity: definition.entity,
      states: rule.states as unknown[],
      fields: rule.fields as string[],
      ...(typeof rule.field === 'string' && rule.field ? { field: rule.field } : {}),
      message: typeof effect?.message === 'string' && effect.message
        ? effect.message
        : `${(rule.fields as string[]).join(' / ')} cannot be changed in this state`,
    });
  }
  return found;
}

/**
 * 这次更新有没有动到被冻结的列 —— 动了就返回那句话。
 *
 * `previous` 是写之前那一行;create 没有前身,调用方传 `null`,这一族一句话都不说。
 * `stateField` 由调用方从实体上取,规则自己写了 `field` 时以规则为准。
 */
export function freezeProblem(
  constraint: FreezeConstraint,
  stateField: string | undefined,
  previous: Record<string, unknown> | null,
  merged: Record<string, unknown>,
): string | null {
  if (!previous) return null;
  const column = constraint.field ?? stateField;
  // 读不到状态就不冻。一个没有生命周期的实体上写 `freezeAfter` 是作者的笔误,而静默拒绝
  // 每一次更新是这个笔误最坏的一种表现 —— 报出来的地方在 `derive`,不在这里。
  if (!column) return null;
  if (!listedIn(constraint.states, previous[column])) return null;
  for (const field of constraint.fields) {
    // 只看**送来了**的列。`merged` 是旧行叠上改动,所以一列没被改时两边逐字相同;
    // 而一次不含这一列的部分更新在这里也天然落空。
    if (!Object.hasOwn(merged, field)) continue;
    if (!sameValue(previous[field], merged[field])) return constraint.message;
  }
  return null;
}

export type ChildRollupRequirement = {
  entity: string;
  /** 父记录上那一列 rollup 的名字。合计为 0 就是「一条子行都没有」。 */
  rollup: string;
  message: string;
};

/**
 * 「子行一条都没有的父记录不许往前走」——`requireParentState` 的镜像那一半。
 *
 * 那一族是**父记录的状态挡子记录的写入**(门店停业时不能开台);这一族是**子行的存在挡父记录的
 * 推进**(没有商品的销售不能交付)。同一条关系边,从两头看,所以两族共用一套词。
 *
 * `{ effect: { requireChildren: { rollup: "saleTotal" }, message } }`
 *
 * 由来是一份土耳其销售交付的 D0 blocker,逐字:「以 Developer 创建 JUDGE-R1-001 时未录入任何
 * 商品或支付,界面显示 Eklendi;详情显示 Sale total ₺0、Payment total ₺0,随后交付动作仍成功
 * 并回读为 delivered」。Final 0.026,D0=0.10 —— D0 是乘数,扣的是全部。
 *
 * **判据的钩子就在那条证据里**:详情页**能显示** Sale total 和 Payment total,说明那个实体
 * 已经声明了对子行的 rollup。一个声明了「这些子行的合计」的父记录,在合计为 0 时等于自己说出了
 * 「一条子行都没有」——那句话已经在载荷里,不必作者再讲一遍。这一点很要紧:文件里
 * 「声明式的那三种」那一段记着 round-32 的账,14 份交付里 9 份的 `business-rules.ts` 与模板
 * 逐字节相同。一条要靠作者额外声明才存在的规则,在批量生成里等于不存在。
 *
 * 所以这一族**主要靠合成**,声明只是给作者一个改措辞和关开关的入口。量出来的比例正是这条
 * 设计的理由:73 份载荷里 52 份声明过 rollup,而声明过 `requiresChildren` 的只有 4 份 ——
 * 运行时那一头(`required-children.ts`)一直是好的,缺的从来只是那句声明。
 *
 * 合成的判据是「**无过滤的** sum/count rollup + 这个实体有生命周期」,四条边界都在下面
 * 各自的注释里,而它不是猜的:那 4 份声明过 `requiresChildren` 的载荷里,被要求的子行集合
 * **每一份**都恰好是一条无过滤 rollup 聚合的那一批(`JournalEntry`←`JournalLine`、
 * `Orcamento`←`ItemOrcamento`、`Service`←`ServiceUpdate`、`Dava`←`Taraf`)。
 */
export function childRequirementsOf(plan: DomainPlan): ChildRollupRequirement[] {
  const found: ChildRollupRequirement[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation' || typeof definition.entity !== 'string') continue;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const rule = effect?.requireChildren as Record<string, unknown> | undefined;
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) continue;
    // 没写 rollup 名字的声明什么也没说。读成「随便挑一列」会让这道门判在作者没指的列上,
    // 和 `uniqueConstraintsOf` 拒绝空数组同一条理由。
    if (typeof rule.rollup !== 'string' || !rule.rollup) continue;
    found.push({
      entity: definition.entity,
      rollup: rule.rollup,
      message: typeof effect?.message === 'string' && effect.message
        ? effect.message
        : `${definition.entity} has no ${rule.rollup} rows yet`,
    });
  }
  // 声明过的排在合成的前面,同一个 `实体 + 列` 只留一条:作者那句 `effect.message` 比默认
  // 句子对读者有用得多 —— 和 `uniqueConstraintsOf` 同一条。
  const taken = new Set(found.map(item => `${item.entity}\u0000${item.rollup}`));
  for (const entity of plan.entities ?? []) {
    const entityName = typeof entity.name === 'string' ? entity.name : '';
    if (entityName === '') continue;
    const fields = entity.fields ?? [];
    // 「推进」得有个状态机才谈得上。一个没有生命周期的实体没有「离开初态那一次」,合成一条
    // 规则出来只会让它在每一次普通更新上说话。
    //
    // 两处都问,因为同一件事在两种形状里各写了一遍:**编译过的** `DomainPlan` 把状态机提到
    // `plan.stateMachines`(运行时读的就是这一份),而**原始载荷**把 `transitions` 挂在那一列
    // 字段上(`derive` 与合成的静态检查读的是这一份)。只认一种,这一族会在其中一条路上
    // 整体静默失效 —— 而静默失效正是这条缺陷本身的形状。
    const hasLifecycle = (plan.stateMachines ?? []).some(machine => {
      const owner = (machine as { entity?: unknown }).entity;
      const transitions = (machine as { transitions?: unknown }).transitions;
      return owner === entityName && Array.isArray(transitions) && transitions.length > 0;
    }) || fields.some(field => {
      const transitions = (field as { transitions?: unknown }).transitions;
      return Array.isArray(transitions) && transitions.length > 0;
    });
    if (!hasLifecycle) continue;
    const switches = (entity as { requireChildren?: unknown }).requireChildren;
    // 整个实体一行关掉。
    if (switches === false) continue;
    for (const field of fields) {
      const spec = (field as { rollup?: unknown }).rollup as Record<string, unknown> | undefined;
      if (!spec || typeof spec !== 'object' || Array.isArray(spec)) continue;
      const fieldName = typeof (field as { name?: unknown }).name === 'string'
        ? String((field as { name?: unknown }).name)
        : '';
      if (fieldName === '') continue;
      // 只有 sum 和 count 的空集是 0。`rollup-fields.ts` 自己写着 average/min/max 在空集上
      // 没有值,而一个 null 在这道门上是「比不出来」—— 合成一条永远放行的规则只是噪音。
      if (spec.aggregate !== 'sum' && spec.aggregate !== 'count') continue;
      if (typeof spec.entity !== 'string' || !spec.entity) continue;
      if (typeof spec.via !== 'string' || !spec.via) continue;
      if (spec.aggregate === 'sum' && (typeof spec.field !== 'string' || !spec.field)) continue;
      // 带 `where` 的条件聚合不合成。`where` 说的是「哪些行算数」,于是它的 0 有第二种读法:
      // 子行有,但都被过滤掉了(全部已取消)。那是「金额为 0」不是「一条都没有」,而两句话
      // 在这道门上给相反的答案 —— 分不清的时候放行,是本文件反复出现的原则。
      if (spec.where && typeof spec.where === 'object') continue;
      // 单列关掉。关的是列而不是实体,因为一份 PRD 说得出「未付款也能先发货」而说不出
      // 「没有商品也能发货」—— 同一个实体上两列 rollup 的答案本来就可以不一样。
      if (switches && typeof switches === 'object' && !Array.isArray(switches)
        && (switches as Record<string, unknown>)[fieldName] === false) continue;
      const key = `${entityName}\u0000${fieldName}`;
      if (taken.has(key)) continue;
      taken.add(key);
      found.push({
        entity: entityName,
        rollup: fieldName,
        message: `${entityName} has no ${fieldName} rows yet`,
      });
    }
  }
  return found;
}

/**
 * 这次推进要不要拦 —— 拦就返回那句话。
 *
 * `advancing` 由调用方算:**只有离开初始状态那一次**是 `true`。后续状态间的流转一律不判,
 * 理由和 `required-children.ts` 的「关闭态例外」是同一条,而且那不是一个特例是这条规则的一半:
 * 一笔已经推进过的单子必须还能被收尾、被取消、被退回,否则这道门就变成一个没有出口的房间。
 *
 * **rollup 为 0 有可能是合法的** —— 免费订单、零余额账户、全赠品单。所以这道门不无条件硬拒,
 * 它只在三件事同时成立时说话:那一列是一个覆盖「必需子行集合」的无过滤合计(由
 * `childRequirementsOf` 判)、这是离开初态那一次推进、并且那个合计**读得出一个数而且正好是 0**。
 * 想要连这一次也放过的产品把开关写成 `requireChildren: false`(或单列 `{ 列名: false }`)。
 *
 * 「比不出来」一律放行:那一列没送来、是空、或者读不出数,都不是「不合法」。同一条原则写在
 * `parentStateProblem`、`totalConflict` 和 `totalOf` 上。
 *
 * 负数放行:一张全额折让的红单合计是负数,而它有子行。这道门问的是**存在性**,不是金额的正负 ——
 * 把「小于等于 0」当判据会把红单一起锁死,而那是另一件事(那是 `total` 那一族的地盘)。
 */
export function emptyRollupProblem(
  requirement: ChildRollupRequirement,
  parent: Record<string, unknown>,
  advancing: boolean,
): string | null {
  if (!advancing) return null;
  const value = parent[requirement.rollup];
  if (value === undefined || value === null || value === '') return null;
  const total = Number(value);
  if (!Number.isFinite(total)) return null;
  return total === 0 ? requirement.message : null;
}

export type OverlapConstraint = {
  entity: string;
  /** 时间段归谁 —— 一个关系字段或一个文本字段。 */
  subject: string;
  start: string;
  end: string;
  /** 只有满足这个条件的记录之间才算冲突。两边都要满足。 */
  when?: { field: string; values: unknown[] };
  message: string;
};

/**
 * 「同一个主体身上,两段时间不许相交」。
 *
 * `{ effect: { noOverlap: { subject: "employee", start: "startsAt", end: "endsAt",
 *    when: { field: "status", values: ["已发布"] } }, message } }`
 *
 * `when` 对**两边**都要成立,不是只筛别人。业务原话是「已发布的班次不重叠」——一张还没发布的
 * 草稿和一张已发布的班次相交不是冲突,而把 `when` 只当成对既有行的筛子会让草稿被自己将来的
 * 状态提前拒掉。
 *
 * 区间按左闭右开算:`[start, end)`。上一段的结束时刻等于下一段的开始时刻不算相交,这是排班、
 * 会议室、床位三种用法共同的读法。
 */
export function overlapConstraintsOf(plan: DomainPlan): OverlapConstraint[] {
  const found: OverlapConstraint[] = [];
  for (const policy of plan.policies ?? []) {
    if (policy.kind !== 'rule') continue;
    const definition = policy.definition as Record<string, unknown> | undefined;
    if (definition?.type !== 'validation' || typeof definition.entity !== 'string') continue;
    const effect = definition.effect as Record<string, unknown> | undefined;
    const rule = effect?.noOverlap as Record<string, unknown> | undefined;
    if (!rule || typeof rule !== 'object' || Array.isArray(rule)) continue;
    const { subject, start, end } = rule as Record<string, unknown>;
    if (typeof subject !== 'string' || !subject) continue;
    if (typeof start !== 'string' || !start || typeof end !== 'string' || !end) continue;
    const when = rule.when as Record<string, unknown> | undefined;
    const scoped = when && typeof when === 'object' && !Array.isArray(when)
      && typeof when.field === 'string' && when.field
      && Array.isArray(when.values) && when.values.length > 0
      ? { field: when.field, values: when.values as unknown[] }
      : undefined;
    found.push({
      entity: definition.entity,
      subject,
      start,
      end,
      ...(scoped ? { when: scoped } : {}),
      message: typeof effect?.message === 'string' && effect.message
        ? effect.message
        : `${subject} already has an overlapping ${definition.entity}`,
    });
  }
  return found;
}

/** 这条记录的时间段。三样缺一样、或者结束早于开始,都取不出来 —— 那是 `refuse` 的地盘。 */
function span(
  constraint: OverlapConstraint,
  row: Record<string, unknown>,
): { subject: unknown; from: number; to: number } | null {
  const subject = row[constraint.subject];
  if (subject === undefined || subject === null || subject === '') return null;
  const from = instant(row[constraint.start]);
  const to = instant(row[constraint.end]);
  if (from === null || to === null || to <= from) return null;
  if (constraint.when && !listedIn(constraint.when.values, row[constraint.when.field])) return null;
  return { subject, from, to };
}

/**
 * 这条记录和同一个主体下的哪一段撞了 —— 撞了返回那句话,没撞返回 `null`。
 *
 * `selfId` 是更新时这条记录自己的 id,拿来把自己排除掉:把班次往后挪十分钟不该撞上挪之前的它。
 */
export function overlapConflict(
  constraint: OverlapConstraint,
  incoming: Record<string, unknown>,
  siblings: readonly Record<string, unknown>[],
  selfId?: string | null,
): string | null {
  const mine = span(constraint, incoming);
  if (!mine) return null;
  const clash = siblings.some(row => {
    if (selfId != null && String(row.id ?? '') === String(selfId)) return false;
    const theirs = span(constraint, row);
    if (!theirs || !sameValue(theirs.subject, mine.subject)) return false;
    return mine.from < theirs.to && theirs.from < mine.to;
  });
  return clash ? constraint.message : null;
}
