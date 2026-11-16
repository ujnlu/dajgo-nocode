// 一个值,能不能存进它声明的那一列。
//
// 到这个文件存在为止,答案是「都能」。`normalizeData` 只做两件事:丢掉实体没声明的键,和检查
// 必填项在不在。类型一个字都不看 —— 一个 `number` 列收得下 `"abc"`、`Infinity`、`-1` 和
// `1e309`,写进去 200,页面照常渲染,而那一列从此不是一个数。
//
// 声明其实一直都在,只是到不了这里。`min` / `max` 由载荷写、`projectContract` 投进
// `contract.ts`、`entity-form.tsx` 挂在 `<input type="number">` 上 —— 而 `compileField`
// 是一张白名单,这两个键不在名单上,于是同一条声明只在**弱的那一侧**被强制。一个 input 的
// min 是绕得过去的:直接打 tRPC 就写进去了。一份交付的验收把这条记在错误预防上:
//
//   在浏览器与服务端同时强制金额为有限正数并限制合理上限,拒绝非法值且保持数据不变。
//
// 「同时」说的是那道白名单的缺口,「保持数据不变」说的是这个文件 —— 拒绝要发生在写之前。
//
// 每一条规则都要能说出它凭什么,而不是凭一个看起来稳妥的默认值:
//
//   有限     —— `NaN` / `Infinity` / `"abc"` 不是这一列能持有的值,任何行业都不是。
//   整数     —— `integer` 自己声明的。
//   量级     —— 超过 `Number.MAX_SAFE_INTEGER` 的数在 JSON 和 SQLite 之间来回一趟就不再是
//               它自己了。这是结构上限,不是谁觉得合适的上限。
//   声明的界 —— 载荷写了 `min` / `max` 才有,没写就没有。凭空造一个「合理」的钱数上限是在替
//               这门生意做决定。
//   非负     —— **只对数得清的东西**。钱本来就会为负(退款、红冲、盈亏、差额),给金额加一条
//               非负会把一整类真实业务判成非法。判据直接复用 `numeric-anomaly.ts` 在 416 个
//               包上标定过的那张词表:101 个 `number`/`integer` 字段带这些词,读下来全是真的
//               计数(件数、座位数、库存吨数、Stock、Quantity),而 金额/余额/差额/单价/总价/
//               盈亏/温度/评分/占比 一个都不匹配。
//
// 那张词表在这里是**第二份**,而不是一个 import:它住在 `components/structures/`,那是客户端
// 的目录,服务端不该向客户端组件伸手。两份靠 `tests/count-words-agree.test.mjs` 钉在一起 ——
// 和 `locale-tables-agree` 对同一种重复的处理是同一条。
import { DomainRepositoryError } from './error';
import { domainPlan } from './plan';
import type { DomainEntity, DomainField } from './types';
import { refuse, uploadValueProblem, useRefusalLocale } from './upload-values';

// 拒绝用产品自己的语言说,而语言只有一个来源:契约声明的那个 `locale`。
//
// 声明在 plan 上而不是在这个文件里 —— `domain-plan.mjs` 编译时写它,`contract-runtime.ts`
// 已经按它做 `localeCompare`("The product's own locale, not this file's")。喂进去这个动作放在
// 这里而不是 `upload-values.ts` 里,是因为那个文件到今天只有一个会被擦掉的 `import type`,
// 于是它是这一族里唯一能被直接 `import()` 的模块;那边顶上的注释记着这件事。
//
// 接线是可选的、不是必须的:这一族文件在两条测试里被 `stripTypeScriptTypes` +
// `runInNewContext` 载入,import 被正则删掉、依赖靠手写沙箱注进来,所以一个旧沙箱里
// `useRefusalLocale` 和 `domainPlan` 都可能不存在。缺席时什么都不做 —— 文案回到中文那一列,
// 也就是这些测试断言的那一份 —— 而不是让一次 import 抛 `ReferenceError`。
if (typeof useRefusalLocale === 'function' && typeof domainPlan === 'object' && domainPlan) {
  useRefusalLocale((domainPlan as { locale?: unknown }).locale);
}

/** 数得清的东西存在哪些类型里。`decimal` 和 `currency` 一样是有符号的:比率、温度都住在那里。 */
const COUNT_TYPES = new Set(['number', 'integer']);

/** 与 `components/structures/numeric-anomaly.ts` 的 `A_COUNT` 逐字一致。 */
const A_COUNT = /数量|件数|台数|个数|份数|存量|库存|在库|人数|人次|座位数|房间数|\b(?:stock|quantity|qty|count|inventory|on[\s-]?hand|headcount|seats?|units?)\b/iu;

const NUMERIC_TYPES = new Set([
  'number', 'integer', 'currency', 'decimal', 'percent', 'percentage', 'rating', 'duration',
]);
const DATE_TYPES = new Set(['date', 'datetime', 'timestamp', 'time']);
// Browser date/datetime controls exchange complete ISO calendar values. Parse their
// components before Date.parse: the latter silently rolls e.g. February 30 into March.
// A numeric timestamp is checked separately; locale-dependent short strings are not
// calendar values and must not acquire different meanings on different runtimes.
const CALENDAR_VALUE = /^([+-]\d{6}|\d{4})-(\d{2})-(\d{2})(?:[Tt ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:[Zz]|[+-]\d{2}:?\d{2})?)?$/u;

/**
 * 文本日期的日历分量对不对。数字时间戳不走这里 —— 它由 `fieldValueProblem` 的日期分支自己先
 * 答完。剩下的 ISO 语法、时区偏移和「这个时刻能不能表示」由调用处那一次 `Date.parse` 收尾。
 */
function calendarComponentsAgree(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  const text = value.trim();
  const parts = CALENDAR_VALUE.exec(text);
  if (!parts) return false;
  const year = Number(parts[1]), month = Number(parts[2]), day = Number(parts[3]);
  // ISO expanded years have no negative zero; JS otherwise falls back to legacy parsing.
  if (Object.is(year, -0)) return false;
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const monthDays = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (day > monthDays[month - 1]) return false;
  // Do not compare the parsed UTC day to the local date: a valid offset can cross midnight.
  return parts[4] === undefined
    || (Number(parts[4]) <= 23 && Number(parts[5]) <= 59 && Number(parts[6] ?? 0) <= 59);
}
// The allocator deliberately continues the shape already present in the column: `13`
// for a bare sequence, or `WO-0013` for a business document number. `domain-plan` maps
// autonumber to logicalType `integer`, so generic numeric validation would reject the
// second shape immediately after the server itself generated it.
const AUTONUMBER_SHAPE = /^(.*?)(\d+)$/u;

/**
 * 载荷声明的一个界,两种拼法都读:字段顶层的 `min` / `max`(416 个包写的那种),和
 * `validation` 里的同名键(`payload-help` 记的那种)。都没有就是 `null`。
 */
function boundOf(field: DomainField, key: string): number | null {
  const top = (field as Record<string, unknown>)[key];
  if (typeof top === 'number' && Number.isFinite(top)) return top;
  const nested = field.validation?.[key];
  return typeof nested === 'number' && Number.isFinite(nested) ? nested : null;
}

function typeOf(field: DomainField): string {
  return String(field.logicalType ?? field.sourceType ?? '').toLowerCase();
}

function countsThings(field: DomainField): boolean {
  if (!COUNT_TYPES.has(typeOf(field))) return false;
  return [String(field.label ?? ''), String(field.name)].some(part => A_COUNT.test(part));
}

/** 一句拒绝里指的是哪一格。给人看的 `label` 优先,没有才退到列名。 */
function labelOf(field: DomainField): string {
  return field.label || field.name;
}

/**
 * 这一列声明的正则,两种拼法都读。
 *
 * `boundOf` 为 `min`/`max`/`minLength`/`maxLength` 早就两种都读了 —— 字段顶层一处、
 * `validation` 里一处 —— 而 `pattern` 只读了后者。实测 416 个包的 `app-definition.json`:
 * **顶层写 `pattern` 361 次,`validation` 里 0 次**(`minLength` 281 / `maxLength` 381 同样
 * 全在顶层)。也就是说语料里声明的每一条身份证号 / 单号 / 邮箱格式,在服务端一条都没生效过
 * —— 声明得出、`compileField` 也把它编进了契约,而读它的那一行看的是另一个地方。这跟
 * `min`/`max` 当初「只到浏览器不到服务端」是同一种病,只是这一次两种拼法都已经在契约里,
 * 差的只是读者。
 *
 * 顶层优先、`validation` 兜底,和 `boundOf` 的顺序一致。
 */
function patternOf(field: DomainField): string | null {
  for (const candidate of [(field as Record<string, unknown>).pattern, field.validation?.pattern]) {
    if (typeof candidate === 'string' && candidate) return candidate;
  }
  return null;
}

/**
 * 一个选项声明成什么样子,它的**值**是哪一个。两种拼法都读:裸字符串,和 `{ label, value }`
 * ——`optionValue` 在 `demo-fixtures.ts` 和 `domain-plan.mjs` 里逐字是同一句,而那两处一个住在
 * 播种器、一个住在编译期,都不是服务端校验能 import 的地方。比的是 `value` 而不是给人看的
 * `label`:存进列里的是前者,拿后者比会把每一次合法写入判成越界。
 */
function optionValue(option: unknown): unknown {
  if (!option || typeof option !== 'object') return option;
  const record = option as Record<string, unknown>;
  return 'value' in record ? record.value : record.label;
}

/**
 * 这一列的值域是不是**一张闭合的选项表**。
 *
 * 判据不是「身上有 `options`」——`options` 在别的类型上是另一个意思:关系列的是候选目标
 * (由 `relation-write.ts` 判,按枚举比会把每一次合法的关系写入都拒掉),数字列的是快捷输入
 * 而它的界是既有的 `min`/`max` 那一套。真正声明「只许这几个」的是 `logicalType === 'enum'`,
 * 而 `domain-plan.mjs` 的 `LOGICAL_TYPES` 把 `select` / `singleSelect` / `status` / `tag` /
 * `multiSelect` / `enum` 六种源类型都映到它 —— 也正是 `CLOSED_OPTION_FIELD` 那张表。
 *
 * 和 `scheduled-jobs.ts:84` 的 `boundedEnum` 是同一句判据,那里已经这么读了;这里补的是它在
 * **所有**写入路径上都没有过的那个读者。空的 / 缺席的 / 不是数组的 `options` 一律当成
 * 「这一列没有闭合值域」,而不是「什么都不许填」。
 */
function closedOptionValues(field: DomainField): unknown[] | null {
  if (typeOf(field) !== 'enum') return null;
  // 关系是关系,即使它被声明成了 enum:目标由 `relationWriteProblem` 认,不由这张表认。
  if (field.relation !== undefined || field.referenceFrom !== undefined) return null;
  if (!Array.isArray(field.options) || field.options.length === 0) return null;
  const values = field.options.map(optionValue).filter(value => value !== undefined && value !== null);
  return values.length > 0 ? values : null;
}


type StateMachineSpec = {
  entity: string;
  field: string;
  states?: ReadonlyArray<unknown>;
  transitions?: ReadonlyArray<{ to?: unknown }>;
};

/**
 * 这份构建声明的状态机,从哪里问。
 *
 * 这个文件读不到 `plan.ts` —— 它是所有写入路径共用的那道字段域校验,而 `repository.ts` 从
 * `./plan` 读一个编译期常量,反向 import 会把这个文件也绑到那份产物上,连单测都装不起来
 * (`transition-payload-field-domain` 正是逐个字段直接调它)。所以由 `repository.ts` 在加载时
 * 把自己的读法交进来一次,而 `assertFieldValues(entity, data)` 那个调用形状一个字不动。
 *
 * 没接线时返回空表:一列只按自己的 `options` 判,也就是这个文件本来的行为。
 */
let stateMachineSource: (entityName: string) => ReadonlyArray<StateMachineSpec> = () => [];

export function useStateMachines(source: (entityName: string) => ReadonlyArray<StateMachineSpec>): void {
  stateMachineSource = source;
}

/**
 * 一列上的选项表,和这一列的**状态机**说得出来的那些状态,是同一个值域的两半。
 *
 * `options` 是表单画出来的那张下拉表;状态机的 `states` / `transitions[].to` 是这条生命周期
 * 真正走得到的地方。两者常常不重合 —— 一个「归档」只由受限的那条边走得到,载荷就不必把它也
 * 写进 `options`(界面上本来也不该让人手选它)。只读 `options` 的话,这一列的合法终点会被判成
 * 越界,于是**受限的那条边根本走不到它自己的授权检查**:`normalizeData` 先一步抛「不是可选项
 * 之一」,而那不是拒绝的理由 —— 授权才是,而它说出来的是另一句话。
 *
 * 所以这里把两半并起来当值域。谁能走哪条边仍然只由 `recordTransitionAllowed` /
 * `transitionRestrictionRefuses` 回答;这个函数只管「这个值是不是这一列说得出来的」。
 */
function declaredStatesOf(entity: DomainEntity): Map<string, Set<string>> {
  const byField = new Map<string, Set<string>>();
  for (const machine of stateMachineSource(entity.name)) {
    if (machine.entity !== entity.name || typeof machine.field !== 'string') continue;
    const held = byField.get(machine.field) ?? new Set<string>();
    for (const state of machine.states ?? []) {
      const value = optionValue(state);
      if (value !== undefined && value !== null && value !== '') held.add(String(value));
    }
    // 边的终点也算 —— 一份载荷可以只写 `transitions` 而不单列 `states`,而它走得到的地方
    // 就是这一列说得出来的地方。
    for (const transition of machine.transitions ?? []) {
      if (typeof transition?.to === 'string' && transition.to !== '') held.add(transition.to);
    }
    byField.set(machine.field, held);
  }
  return byField;
}

/**
 * 这个值放进这个字段,哪里不对 —— 说不出哪里不对就返回 `null`。
 *
 * 返回一句话而不是抛异常,是为了让**字段级**的反馈成为可能:调用方知道是哪个字段,把字段和
 * 这句话一起交出去,表单就能把它指到那一格上。一句笼统的「保存失败」是同一次验收里的另一条。
 *
 * `lifecycleStates` 是这一列的状态机说得出来的那些值(见 `declaredStatesOf`),不传就只按
 * `options` 判 —— 没有状态机的列本来也没有这一半。
 */
export function fieldValueProblem(
  field: DomainField,
  value: unknown,
  lifecycleStates?: ReadonlySet<string>,
): string | null {
  // 空不是错:必填由 `normalizeData` 自己那一段回答,而一个可空列的空值是它正常的状态。
  if (value === null || value === undefined || value === '') return null;
  // 派生列不校验：它的值是读的时候算出来的（`formula` / `rollup`），表单里也没有它的输入框，
  // 送上来的只是上一次读回的显示值。实测一份库存台：「高于最低库存」= 库存数量 − 最低库存，
  // 一行 3 − 4 = −1 是真实的欠库存；编辑这一行的库存数量，编辑表单把整条记录送回，计数词表
  // 把这一列判成「不能小于 0」，于是**改不了库存数量**——请求写明的能力被一个没人能填的格子
  // 挡住。派生列的界是算出来的事实，不是输入，拒绝它拒绝的是读者上一次看到的数。
  if (field.derived === true || field.formula !== undefined || field.rollup !== undefined) return null;
  const uploadProblem = uploadValueProblem(field, value);
  if (uploadProblem) return uploadProblem;
  if (field.sourceType === 'autonumber') {
    const valid = typeof value === 'number'
      ? Number.isSafeInteger(value)
      : AUTONUMBER_SHAPE.test(String(value));
    return valid ? null : refuse('field.autonumberShape', { label: labelOf(field) });
  }
  const type = typeOf(field);

  // 声明成邮箱/网址/电话的列,一直只有浏览器那层 `<input type="email">` 在看,直接打 tRPC
  // 就绕过去了 —— 评测记下的正是这一幕:「明显无效的邮箱格式仍通过保存并污染持久化数据」。
  // 417 个出厂包里 338 个(81%)带着这三类列(email 252、phone 267、url 67),而服务端一列都不问。
  //
  // 判据故意保守:种子行是模型现写的,一条真实的 `ayse.yilmaz@klinik.com.tr` 或
  // `+90 (532) 111 22 33` 都得照旧过。只拒**说不出是什么**的那种 —— 没有 `@`、域名里没有点、
  // 值里夹着空白、或者一个「电话」里根本没有足够的数字。宽到能放过全世界的写法,严到
  // `not-an-email`、`n/a`、`javascript:alert(1)` 进不来。
  //
  // 看的是 `sourceType` 而不是 `typeOf()`:这三类列**编译之后 `logicalType` 是 `string`**
  // (生成器里那句 `['text','string'].includes(logicalType) && !['email','url','phone'].includes(sourceType)`
  // 正是为此才多问一次)。按 `typeOf()` 写的话这一整段永远不会跑到,是一道看着齐全的墙纸。
  const format = String(field.sourceType ?? '').toLowerCase();
  if (format === 'email') {
    const text = String(value).trim();
    // 本地部分排掉 `<>"`(){}[];,\` —— 这些在实际邮箱里非法,而在注入载荷里必备:
    // `"><script>@x.com` 是一个能过朴素 `[^\s@]+` 的 XSS 载荷,评测正好点名要一条独立注入
    // 载荷的服务端 readback。撇号**不排**:`o'brien@x.ie` 是合法写法,而这条路上的值都走
    // 参数化查询,单引号本身不是注入面。Unicode 字母照旧放过(`김민준@example.kr` 是真实写法)。
    return /^[^\s@<>"`(){}\[\];,\\]+@[^\s@.<>"`(){}\[\];,\\]+(\.[^\s@.<>"`(){}\[\];,\\]+)+$/u
      .test(text) ? null : refuse('field.notAnEmail', { label: labelOf(field) });
  }
  if (format === 'url') {
    const text = String(value).trim();
    // 带协议的按协议判:`javascript:` / `data:` 这两个进得来就是一个可点的注入面。
    const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/u.exec(text);
    if (scheme) {
      const safe = ['http', 'https', 'mailto', 'tel'].includes(scheme[1].toLowerCase());
      return safe && !/\s/u.test(text) ? null : refuse('field.notAUrl', { label: labelOf(field) });
    }
    // 没写协议的,至少要像个域名:一个点,两边都有东西,中间没有空白。
    return /^[^\s.]+(\.[^\s.]+)+(\/\S*)?$/u.test(text) ? null : refuse('field.notAUrl', { label: labelOf(field) });
  }
  if (format === 'phone') {
    const text = String(value).trim();
    const digits = (text.match(/\d/gu) ?? []).length;
    // 连着四个以上字母的不是号码,是一句话(`n/a`、`TBD`、`call the office`)。分机的
    // `ext` / `dahili` / `内线` 是真实写法,所以只拦长串字母,不拦所有字母。
    const prose = /[A-Za-z\u00C0-\u024F\u4E00-\u9FFF]{4,}/u.test(text);
    return digits >= 6 && !prose ? null : refuse('field.notAPhone', { label: labelOf(field) });
  }

  if (NUMERIC_TYPES.has(type)) {
    // 表单送来的是字符串。千分位和空白是显示,不是值。
    const parsed = typeof value === 'number' ? value : Number(String(value).replace(/[,\s]/gu, ''));
    if (typeof value === 'boolean' || !Number.isFinite(parsed)) {
      return refuse('field.notANumber', { label: labelOf(field) });
    }
    if (Math.abs(parsed) > Number.MAX_SAFE_INTEGER) {
      return refuse('field.unsafeMagnitude', { label: labelOf(field) });
    }
    if (type === 'integer' && !Number.isInteger(parsed)) {
      return refuse('field.notAnInteger', { label: labelOf(field) });
    }
    // 载荷自己声明的界。两种拼法都读:416 个包写的是字段上的 `min` / `max`,而
    // `payload-help` 记的是 `validation` 里的同名键 —— 两种都是同一句话,读一种等于让另一种
    // 静默失效。
    const min = boundOf(field, 'min');
    // 推断出来的非负让位给**写出来的**界。
    //
    // 上面那张词表是在 416 个包上标定过的,对不声明任何界的列是对的。但它此前无条件先返回,
    // 于是一列**有符号的流水**说不出自己是有符号的:声明 `min: -1000000` 一个字都不起作用,
    // 因为计数规则先答完了。
    //
    // 代价在同一个产品里就自相矛盾:一份租赁台账的库存流水,种子写进了 -6 / -8 的盘亏行,
    // 而同一条记录从产品自己的表单再输一次会被拒 ——「变动数量 不能小于 0」。演示数据是这个
    // 产品自己造的,却过不了这个产品自己的校验。
    //
    // 作者写了界就是作者说了算:词表继续管那些什么都没声明的列(语料里 101 个,全是真的计数),
    // 而一句显式的 `min` 是一个决定,不是一次疏忽。
    if (min === null && countsThings(field) && parsed < 0) {
      return refuse('field.belowMinimum', { label: labelOf(field), bound: 0 });
    }
    if (min !== null && parsed < min) return refuse('field.belowMinimum', { label: labelOf(field), bound: min });
    const max = boundOf(field, 'max');
    if (max !== null && parsed > max) return refuse('field.aboveMaximum', { label: labelOf(field), bound: max });
    return null;
  }

  // 声明了闭合选项表的列:值必须是表里的一个。这条在此之前**一个读者都没有** —— 数字的界、
  // 字符串的长度与 `pattern`、日期的形状都在这个函数里被问过,而 `options` 没有,于是
  // 「12 个预定义选项」在 create / update / transition 三条路上同时形同虚设:一个 `status` 或
  // `cancelReason` 列收得下任意文本,写进去 200。补在这里而不是某一条 verb 上,是因为这个函数
  // 是所有写入路径**唯一共用**的字段域入口(`normalizeData` → `assertFieldValues`);在别处补
  // 等于造第二份校验器,而下一个 verb 照旧绕过去。
  const allowed = closedOptionValues(field);
  if (allowed !== null) {
    // 选项表之外,再并上这一列的状态机说得出来的那些状态 —— 两者是同一个值域的两半,
    // 见 `declaredStatesOf`。
    const permitted = new Set(allowed.map(option => String(option)));
    for (const state of lifecycleStates ?? []) permitted.add(state);
    // 多选存的是一个数组,数组里每一项各自是一个成员 —— 拿整个数组去比会把每一次合法的多选
    // 写入判成越界。空数组是「一个都没选」,由必填那一段回答,不由这里。
    const selected = Array.isArray(value) ? value : [value];
    for (const item of selected) {
      // 数组里的空档和空不是错,和这个函数开头对 `null` / `''` 的处理是同一条。
      if (item === null || item === undefined || item === '') continue;
      // 对象和数组不是一个选项值 —— 拿它们 `String()` 出来的 `[object Object]` 去比没有意义,
      // 而这一列本来也不该收到它们。
      if (typeof item === 'object') return refuse('field.notAnOption', { label: labelOf(field) });
      if (!permitted.has(String(item))) {
        return refuse('field.notAnOption', { label: labelOf(field) });
      }
    }
    return null;
  }

  // 字符串上能从这一个值本身判定的三条。再多就不是这个函数的题了:唯一性要看别的行,
  // 跨字段的条件要看别的列 —— 两者都属于 `business-rules.ts`,而在这里猜它们会把这个函数
  // 变回它取代的那个「声明了没人读」。
  if (typeof value === 'string' && !DATE_TYPES.has(type)) {
    const minLength = boundOf(field, 'minLength');
    if (minLength !== null && value.length < minLength) {
      return refuse('field.tooShort', { label: labelOf(field), bound: minLength });
    }
    const maxLength = boundOf(field, 'maxLength');
    if (maxLength !== null && value.length > maxLength) {
      return refuse('field.tooLong', { label: labelOf(field), bound: maxLength });
    }
    const pattern = patternOf(field);
    if (pattern !== null) {
      // 写坏的正则当作没写,而不是让一次写入抛一个 `SyntaxError`。
      let expression = null;
      try {
        expression = new RegExp(`^(?:${pattern})$`, 'u');
      } catch {
        expression = null;
      }
      if (expression && !expression.test(value)) {
        return refuse('field.patternMismatch', { label: labelOf(field) });
      }
    }
  }

  if (DATE_TYPES.has(type)) {
    // `time` 存的是一天里的时刻(`14:30`),`Date.parse` 读不了它,而它也不该被读成日期。
    if (type === 'time') {
      const parts = typeof value === 'string' ? /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/u.exec(value) : null;
      return parts && Number(parts[1]) <= 23 && Number(parts[2]) <= 59 && Number(parts[3] ?? 0) <= 59
        ? null
        : refuse('field.notATime', { label: labelOf(field), example: '14:30' });
    }
    // 时间戳在这套栈里就是一个数字 —— `createdTime` / `updatedTime` 列由服务端写成毫秒数,
    // `updatedAt` 也是。而 `Date.parse('1788357503603')` 是 NaN:那不是一个日期格式,是一个
    // 被当成字符串读的数字。
    //
    // 于是**一个声明了 `createdTime` 字段的实体,能创建但永远改不了**:创建时服务端盖上
    // 1788357503603,下一次 update 走到这里,它自己盖的那个值被自己判成「需要一个日期」,
    // 每一次编辑都是 400。产物自带的 `domain.behaviour.test.ts` 第一次被完整跑起来时,红的
    // 就是这一条 —— 那条测试在做它该做的事。
    //
    // 数字那一支在文本那一支之前答完,而且只认有限数字:`NaN` / `Infinity` 也是 number,放行
    // 它们等于把这道校验拆了。超出 Date 可表示区间的毫秒数同样不是一个时刻。
    if (typeof value === 'number') {
      return Number.isFinite(value) && Number.isFinite(new Date(value).getTime())
        ? null
        : refuse('field.notADate', { label: labelOf(field) });
    }
    // 文本日期那一半仍然走 `Date.parse` —— 只是先把日历分量拆开验一遍,因为 `Date.parse` 会把
    // 2 月 30 日悄悄滚进 3 月。`Date.parse` 自己吃掉首尾空白,所以这里不必再 trim 一次。
    return calendarComponentsAgree(value) && Number.isFinite(Date.parse(String(value)))
      ? null
      : refuse('field.notADate', { label: labelOf(field) });
  }

  return null;
}

/**
 * 整条记录过一遍。第一个说不通的字段就停 —— 一次只指一个格子,读的人才知道先改哪个。
 *
 * 抛出的是 `BAD_REQUEST`,带上 `field`,因为「保持数据不变」和「告诉我是哪一格」是同一次
 * 验收里的两条,而后者只有在错误本身记得字段名时才做得到。
 */
export function assertFieldValues(entity: DomainEntity, data: Record<string, unknown>): void {
  const lifecycleStates = declaredStatesOf(entity);
  for (const field of entity.fields) {
    if (!(field.name in data)) continue;
    const problem = fieldValueProblem(field, data[field.name], lifecycleStates.get(field.name));
    if (!problem) continue;
    const error = new DomainRepositoryError('BAD_REQUEST', problem);
    (error as { field?: string }).field = field.name;
    throw error;
  }
}
