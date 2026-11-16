// A record's declared fields, labelled and bound.
//
// The smallest file here and the one with the most QA failures behind it. Browser QA
// counts a declared field as *rendered* when a visible `th`, `dt`, `label` or
// `[data-field-name]` carries its name or label, and as *bound* only when a visible
// value sits with it in the right relationship: `dt`→`dd`, `th`→a cell in that
// column, `[data-field-name]`→a nested `[data-field-value]`. Restating the value as
// text in a `div` satisfies neither, and that is what a page written without knowing
// the rule produces -- `did not bind declared field planname to visible result
// values`, six of them in one run, on a page that looked correct.
//
// So the pairing is the component. Values are formatted, not interpreted: a relation
// renders whatever the page resolved it to, because only the page can look up the
// other record.

import type { ReactNode } from 'react';
// 读**本地化后的**契约,不读声明的那一份:切换语言靠 `manus.language` 换整套标签,
// `translateContract` 连 `locale` 一起换;从 `@/contract` 读到的永远是产品声明的那一门,
// 于是一个切到阿拉伯语的界面里这一处仍是英文(实测:「Change my password」「+1 more」)。
import { CONTRACT } from '@/business/localized-contract';
import { cn } from '@/lib/utils';

export type RecordField = {
  readonly name: string;
  readonly label: string;
  readonly type?: string;
  readonly imageFit?: 'contain' | 'cover';
  /**
   * 这一列的钱是哪一种,当它和产品的其余部分不是同一种时。见 `fieldCurrency`:一份巴格达
   * 实验室的验收因为这个缺口被记了一条 —— 列名写着 USD 和 IQD,而屏幕上全是沙特里亚尔。
   */
  readonly currency?: string;
  /**
   * 关系列指向的实体。`record-detail-dialog.tsx` 靠它把值画成一个去处而不是一行字
   * (6eaf301f);那次改动读了这个键,而这个类型里没有它 —— 每一份产物的 typecheck 都报
   * `TS2339: Property 'relationEntity' does not exist on type 'RecordField'`。
   */
  readonly relationEntity?: string;
};

export type RecordFieldsProps = {
  readonly fields: readonly RecordField[];
  readonly record: Readonly<Record<string, unknown>>;
  /** Render one value yourself — a Badge for a status, a link for a relation. */
  readonly renderValue?: (field: RecordField, value: unknown) => ReactNode;
  readonly emptyValue?: string;
  readonly className?: string;
  readonly rowClassName?: string;
};

// The currency a `currency`-typed field is formatted in, in order: what the caller asked
// for, what the domain declared, and only then the locale's own region convention.
//
// The last one used to be a hardcoded `'CNY'` for every product in the corpus — a `pt-BR`
// invoice and an `en-US` quote both rendered `¥`. The region map is a convention, not an
// inference about the business, which is why a declared `CONTRACT.currency` outranks it:
// measured on a real lab console, `locale: zh-CN` with every amount in USD, where the
// region default is as wrong as the hardcoded one was. A region this map does not know
// formats as a plain number rather than in an invented currency — an unsigned amount is
// incomplete, `¥` on a dollar figure is false.
const REGION_CURRENCY: Readonly<Record<string, string>> = {
  CN: 'CNY', TW: 'TWD', HK: 'HKD', MO: 'MOP', SG: 'SGD', JP: 'JPY', KR: 'KRW',
  US: 'USD', CA: 'CAD', MX: 'MXN', BR: 'BRL', AR: 'ARS', CL: 'CLP', CO: 'COP',
  GB: 'GBP', IE: 'EUR', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR',
  PT: 'EUR', AT: 'EUR', BE: 'EUR', FI: 'EUR', GR: 'EUR', CH: 'CHF', SE: 'SEK',
  NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', RU: 'RUB', TR: 'TRY', UA: 'UAH',
  AU: 'AUD', NZ: 'NZD', IN: 'INR', ID: 'IDR', TH: 'THB', VN: 'VND', MY: 'MYR',
  PH: 'PHP', SA: 'SAR', AE: 'AED', IQ: 'IQD', EG: 'EGP', IL: 'ILS', ZA: 'ZAR',
  NG: 'NGN', KE: 'KES',
};

function contractCurrency(locale: string): string | null {
  const declared = (CONTRACT as { currency?: string }).currency;
  if (typeof declared === 'string' && declared) return declared;
  const region = String(locale).split(/[-_]/u)[1]?.toUpperCase();
  return (region && REGION_CURRENCY[region]) ?? null;
}

// 一份产品里不止一种钱。
//
// `CONTRACT.currency` 是**整个产品**一个答案,而它解不掉这份验收记的那一条:
// 「金额虽标注 USD/IQD,却普遍显示沙特里亚尔符号」 —— 一家巴格达实验室,列名分别写着 USD 和
// IQD,而 locale 的地区(`ar-SA`)推出了第三种货币。产品级的键在这里无论填哪一个都有一半是
// 错的,因为这份产品的事实就是两种。
//
// 所以列自己可以说。`field.currency` 优先于产品级的那一个,产品级的又优先于地区惯例 ——
// 三档,从最具体到最泛,每一档都是一句真话而不是一次推断。
function fieldCurrency(field: { currency?: unknown } | null | undefined, locale: string) {
  const declared = field?.currency;
  return typeof declared === 'string' && declared ? declared : contractCurrency(locale);
}

const NUMERIC_TYPES = new Set(['number', 'integer', 'decimal', 'rating', 'duration']);
const MONEY_TYPES = new Set(['currency', 'money', 'price', 'amount']);

// A year is a name, not a quantity. `Intl.NumberFormat` groups every integer past 999,
// and a delivered fleet console printed its 年份 column as 「2,024」 on all six vehicles --
// a value that is right and reads wrong on every row. Measured over the 417 shipped packs:
// six `number` fields are years (出生年份 ×2, 目标年度 ×2, 建造年份, 完成年份) and none of
// the 年度… quantities (年度额度) end in the word, so the rule reads the label's *ending*
// for the Chinese forms and a whole word for the Latin ones. Anything else keeps its
// thousands separator: a 2,000 L tank is a quantity.
const YEAR_FIELD = /年份|年度$|(?:^|[\s_(（\-])(?:year|ano|año|anno|jahr|année|yıl|년도?)(?:$|[\s_)）])/iu;
export function plainNumberField(
  field: { readonly name?: string; readonly label?: string; readonly type?: string } | null | undefined,
): boolean {
  if (!field) return false;
  if (!NUMERIC_TYPES.has(String(field.type ?? '').toLowerCase())) return false;
  return YEAR_FIELD.test(`${field.label ?? ''} ${field.name ?? ''}`.trim());
}

// The declared type formats the value. Nothing else may.
//
// A delivered ledger rendered 发生日期 as `¥NaN`, on every row, real records included.
// The page had decided which columns were money by matching the column *name*:
//
//   if (/amount|budget|expense|price|subtotal|total/i.test(column)) return formatCurrency(value)
//
// `expenseDate` contains `expense`. `Intl.NumberFormat(...).format(Number('2026-08-03'))`
// is `¥NaN`, and every gate passed: typecheck, build, contract, projection, fields, and
// a full browser pass over both viewports. Nothing checks that a rendered number is a
// number. The contract already carries `type` for every field — a name-matching
// heuristic is a second, worse source of truth for something that was never in doubt.
//
// The other half of the rule is the fallback. A formatter that returns `¥NaN` for an
// unparseable value has converted a data problem into a rendering lie; this one returns
// the value as it stands, which is wrong-looking in exactly the way the data is wrong.
// A datetime without the seconds nobody scheduled.
//
// `toLocaleString(locale)` was here, and its defaults include seconds: a zh-CN console
// rendered every appointment as 「2026/9/7 09:00:00」, a column of rows each ending in a
// `:00` that no business in this catalogue records to. Seconds are a machine's precision
// on a surface where the values are appointment times, submission times and due dates.
//
// Built from `resolvedOptions()` rather than by naming the components, because the
// components are not the same in every locale and naming them changes more than the
// seconds: `hour: 'numeric'` drops zh-CN / pt-BR / de-DE / tr-TR / fr-FR's leading zero
// (09:05 -> 9:05), `hour: '2-digit'` adds one to en-US / ja-JP / es-ES, and
// `dateStyle: 'short'` truncates the *year* to two digits in en-US and ko-KR — a
// two-digit year being a worse answer than a redundant `:00`. Asking the locale what it
// resolved for a full datetime and then rebuilding that answer without `second` is the
// only version that leaves everything else alone: verified byte-identical to the previous
// output, minus the seconds, in all ten of zh-CN, en-US, pt-BR, ko-KR, tr-TR, ar-SA,
// ja-JP, de-DE, fr-FR and es-ES.
//
// Same reasoning as the `dateRange` branch above, which already refuses to trim a
// formatted string on the grounds that which part of a date is the year is a fact about
// the locale. Which part is the seconds is the same kind of fact.
//
// Cached per locale: this runs once per datetime cell, and a table is hundreds of them.
//
// Date and time are formatted **separately and joined with one space**, not asked for as
// one string. A zh-CN order list on Safari rendered 「2026/8/2717:10」 — the engine put no
// literal between the day and the hour for that option set — while Chromium and Node put
// a space there. Which separator a locale uses between the two halves is the one part of
// this output no reader needs preserved (en-US's `, ` becomes a space); a missing one is
// a defect on every engine. The digits of each half still come from `resolvedOptions()`.
const DATE_TIME_FORMATS = new Map<string, { format(date: Date): string }>();

function dateTimeFormat(locale: string): { format(date: Date): string } {
  const cached = DATE_TIME_FORMATS.get(locale);
  if (cached) return cached;
  const resolved = new Intl.DateTimeFormat(locale, {
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).resolvedOptions();
  // `resolvedOptions()` widens every component to `string`, so the literal unions the
  // constructor wants have to be asserted back. The values come from `Intl` itself one
  // line up and cannot be anything else.
  const digits = (part: string | undefined) => part as Intl.DateTimeFormatOptions['year'];
  const datePart = new Intl.DateTimeFormat(locale, {
    year: digits(resolved.year), month: digits(resolved.month), day: digits(resolved.day),
  });
  const timePart = new Intl.DateTimeFormat(locale, {
    hour: digits(resolved.hour), minute: digits(resolved.minute), hour12: resolved.hour12,
  });
  const format = { format: (date: Date) => `${datePart.format(date)} ${timePart.format(date)}` };
  DATE_TIME_FORMATS.set(locale, format);
  return format;
}

export function formatFieldValue(
  value: unknown,
  options: string | { type?: string; emptyValue?: string; locale?: string; currency?: string; grouping?: boolean } = {},
): string {
  const settings = typeof options === 'string' ? { emptyValue: options } : options;
  // `locale` is a caller override; nothing calls `RecordFields` with one, so this
  // default is the one every rendered record actually uses. It used to be a literal
  // `'zh-CN'` regardless of the product's own declared language -- a Turkish or
  // Arabic product still formatted every date and number as if it were Chinese.
  // `currency` has no equivalent fact on `CONTRACT` to default from, so it stays a
  // caller override with the same fallback as before.
  const { type = '', emptyValue = '—', locale = CONTRACT.locale ?? 'zh-CN', grouping } = settings;
  const currency = settings.currency ?? contractCurrency(locale);
  if (value === null || value === undefined || value === '') return emptyValue;
  // 非有限数没有任何一种类型印得出来,所以它和「空」是同一格。
  //
  // NaN 走到下面**任何**一条分支,最后都会被某一个 `String(value)` 原样印出来:数值分支的
  // 「不是数就把实际内容交回去」、date 分支的「解析不出就原样印」、以及最后那一行兜底。
  // 三条路给的是同一个字面的 `NaN`。
  //
  // 实测(commit ba0babfc):一份 NightPOS 排班日历把 `schedule.amountField` 指到 `startAt`
  // (`datetime`)上,`Number('2026-09-07T09:00:00Z')` 是 NaN,`formatFieldValue(NaN,
  // {type:'datetime'})` 解析不出日期于是原样印 —— 桌面视口 12 条记录印了 12 个字面的
  // `NaN`,`judge --url` 判 blocker,分数 100 -> 75。而 typecheck / build / 契约门 / smoke
  // **全绿**:没有任何一道门问过「印出来的这个数是不是一个数」。
  //
  // 那一次修的是日历那一处(不数得出来的列不进「量」那一档),这里修的是最后一道:上游任何
  // 一个算错的数 —— 一次除以零、一个 `Number(未填的关系 id)` —— 都不该以「NaN」的形式变成
  // 屏幕上的内容。放在空值判断旁边,是因为它说的是同一句话:这一格没有数可印,不是这一格的数
  // 是 NaN。`—` 看得出是缺,`NaN` 看起来像一个结果。
  if (typeof value === 'number' && !Number.isFinite(value)) return emptyValue;
  // 演示身份的内部串,读成这个产品自己给那个角色起的名字。
  //
  // 归属和审计存的是 `persona-<roleId>`（`actor-subject.ts` 写的 `ownerId:
  // \`persona-${role}\``）。它是一个真实的值,不是占位符 —— 但它是内部标识,印在屏幕上不是
  // 一个人也不是一个岗位。一份 nocode 产物的验收把它和关系字段的内部 id 记在同一条里:
  // 「新建记录详情/导出暴露 initial-customer-1、initial-product-2、persona-developer 等
  // 内部标识」。关系那一半已经由 `RelationLabels` 解掉,这是另一半 —— 走的是另一条代码
  // 路径,因为它不是关系字段,只是一个恰好存着标识串的普通列。
  //
  // 答案在契约自己身上:`CONTRACT.roles` 每一条都有 `label`。查得到就用产品自己的说法,
  // **查不到就原样印出**,和 `historyLabel` 对动作 id 的处理是同一条规矩 —— 这个仓库里
  // 没有一处会替产品发明词,印错一个岗位名比印出一个 id 更难被发现。
  //
  // `(?::.*)?` 是因为同一个前缀还有一种带后缀的写法(`persona-member:member`),角色在
  // 冒号之前那一截。
  if (typeof value === 'string' && value.startsWith('persona-')) {
    const named = /^persona-([A-Za-z0-9_-]+)(?::.*)?$/u.exec(value);
    const role = named && CONTRACT.roles.find(declared => declared.id === named[1]);
    if (role?.label) return role.label;
  }
  // `dateRange` — one field holding both ends, stored as the ISO 8601 interval
  // `2026-08-15/2026-08-19` (see `valueForField` in the fixture generator, and the
  // two-input control `entity-form.tsx` writes it from). Without this branch the interval
  // reached the page verbatim, slash and all, in a column of otherwise localised dates.
  //
  // Guarded on the shape rather than only on `type`, because a value this exact is not
  // something another type produces by accident, and a `dateRange` field whose value some
  // operator typed by hand as free text still has to render as what they typed instead of
  // being silently reformatted into nonsense.
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}\/\d{4}-\d{2}-\d{2}$/u.test(value)) {
    const [from, to] = value.split('/').map(part => new Date(`${part}T12:00:00`));
    if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
      // An en dash with spaces, the typographic form of a range — not a hyphen, which a
      // reader parses as part of the date beside it.
      //
      // The year is printed once when both ends share it, which is the ordinary way a range
      // is written and here also the difference between a value that fits and one that does
      // not: `2026/9/6 – 2026/9/11` is 21 characters and a board card is 162px wide, so the
      // full form truncated to 「2026/9/6 – 2026...」 and threw away the end — the half of a
      // range that carries the news. Through `Intl` rather than by trimming the formatted
      // string: which part of a date is the year is a fact about the locale.
      const short = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' });
      const tail = from.getFullYear() === to.getFullYear()
        ? short.format(to)
        : to.toLocaleDateString(locale);
      return `${from.toLocaleDateString(locale)} – ${tail}`;
    }
  }
  if (Array.isArray(value)) return value.length === 0 ? emptyValue : value.map(String).join('、');
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? emptyValue : value.toLocaleDateString(locale);
  }
  if (typeof value === 'boolean') {
    // Intl has no "yes/no" formatter, so this one word does need an explicit branch --
    // unlike the date/number formatting above, which already follows `locale` on its
    // own. `是`/`否` shipped unconditionally regardless of `locale`, the same defect as
    // `ViewNav.tsx`'s pre-fix navigation count, just written the other language: any
    // non-Chinese product got Chinese for every boolean field.
    //
    // The fix for that was a `zh`-else-English ternary, which is the *shape*
    // `structures/copy.ts` was written to retire: English is a real answer, so nothing
    // about the cell says it was a fallback. Reported from a delivered pt-BR pricing
    // page whose 「Recomendado」 column read `Yes` / `No` in an otherwise Portuguese
    // table -- the product was bilingual in the one place a reader cannot choose.
    //
    // A table here rather than a `pick()` call, because this formatter takes a `locale`
    // *argument* and must answer for the one it was handed, not for `CONTRACT.locale`.
    // Same rule as `pick`: what the table names is used, what it omits falls back to
    // English on its own, and adding a language is one edit.
    //
    // And it has to name *every* language the rest of the renderer answers in, which the
    // first cut did not: four entries against `copy.ts`'s twelve. The three missing
    // languages are not hypothetical — an acceptance review of a delivered ko-KR security
    // console scored its 「VIP」 column 「仍显示 Yes/No」 under content credibility, which is
    // the same defect the pt-BR pricing page above was reported for, in a language the
    // fix for that one did not reach. A partial table is the fallback shape this branch
    // exists to retire: English is a real answer, so a missing row looks like a decision.
    //
    // Keyed on the full tag before the subtag, for the reason `copy.ts`'s `LOCALE_TAG`
    // gives: 简体 and 繁體 are both `zh`, and a `zh-TW` product handed `是`/`否` is being
    // answered in the other written form of its own language. Case-insensitively, because
    // the key is spelled in BCP-47's casing and the tag is lowercased -- the mismatch that
    // kept `pick`'s own 221 Traditional strings off the screen until it was fixed there.
    const tag = String(locale).replace(/_/gu, '-').toLowerCase();
    const language = tag.split('-')[0];
    const words: Record<string, readonly [string, string]> = {
      zh: ['是', '否'], 'zh-TW': ['是', '否'], en: ['Yes', 'No'], pt: ['Sim', 'Não'],
      tr: ['Evet', 'Hayır'], ko: ['예', '아니오'], ja: ['はい', 'いいえ'], fr: ['Oui', 'Non'],
      de: ['Ja', 'Nein'], it: ['Sì', 'No'], es: ['Sí', 'No'], ar: ['نعم', 'لا'],
      in: ['Ya', 'Tidak'], ru: ['Да', 'Нет'], pl: ['Tak', 'Nie'],
    };
    const tagged = Object.keys(words).find(key => key.toLowerCase() === tag);
    const [yes, no] = (tagged && words[tagged]) ?? words[language] ?? words.en;
    return value ? yes : no;
  }
  if (typeof value === 'object') return JSON.stringify(value);

  const normalized = String(type).toLowerCase();
  if (MONEY_TYPES.has(normalized) || NUMERIC_TYPES.has(normalized) || normalized === 'percent') {
    const numeric = typeof value === 'number' ? value : Number(String(value).replace(/[\s,]/gu, ''));
    // Not a number: hand back what is actually there rather than inventing `¥NaN`.
    if (!Number.isFinite(numeric)) return String(value);
    if (normalized === 'percent') {
      return `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(numeric)}%`;
    }
    return new Intl.NumberFormat(locale, MONEY_TYPES.has(normalized) && currency
      ? { style: 'currency', currency, maximumFractionDigits: 2 }
      : { maximumFractionDigits: 2, ...(grouping === false ? { useGrouping: false } : {}) }).format(numeric);
  }
  if (normalized === 'date' || normalized === 'datetime' || normalized === 'timestamp') {
    // A number is epoch milliseconds, and `String(value)` first was the whole bug.
    //
    // `recordFromRow` returns `createdAt` and `updatedAt` as `Number(row.created_at)`, so
    // every record this product renders carries two datetime values that are numbers, and
    // any entity that declares its own `createdAt` field has that field overwritten by the
    // same number on the way out. `new Date("1787984554114")` is not a date — the string
    // parser wants ISO or RFC 2822 and a bare digit string is neither — so this fell to the
    // `String(value)` return below and printed the epoch. Seen on a delivered memorial:
    // 「蜡烛和鲜花日期直接显示 1787984554114」, under a column headed 「日期」.
    //
    // Guarded on the year range rather than taken unconditionally: `new Date(2026)` is
    // 1970-01-01T00:00:02.026Z, and silently dating a record to 1970 is the same class of
    // rendering lie as the `¥NaN` above. A bare year is not a shape the server writes, so
    // this only decides which wrong-looking answer an already-wrong value gets.
    //
    // The same instant arrives as a *string* of digits whenever something between the
    // store and this formatter coerced it -- a business-rules hook writing
    // `String(record.sentAt)` into `json_set`, a CSV import of an epoch column. The
    // number branch above cannot see it and `new Date("1788665674404")` is NaN, so a chat
    // feed printed `1788665674404` under 「Enviado em」. Twelve to fourteen digits is an
    // epoch in milliseconds from 1973 onwards; no calendar spelling is all digits.
    const digits = typeof value === 'string' && /^\d{12,14}$/u.test(value.trim()) ? Number(value) : null;
    const parsed = typeof value === 'number' && Number.isFinite(value) && Math.abs(value) >= 10000
      ? new Date(value)
      : digits !== null ? new Date(digits) : new Date(String(value));
    if (Number.isNaN(parsed.getTime())) {
      // 兜底是「原样印出」—— 值本来是什么就印什么,错得和数据一样明显。而 `NaN` 原样印出来
      // 仍然是一句谎:它不是有人录进去的内容,是上游某一次算术的残骸。
      //
      // 上面那道守卫接住的是数字 NaN;这里接住的是被中间某一层 `String()` 强转过的同一个值
      // —— 与本分支上面那条「12-14 位数字串是 epoch」是同一类成因(业务钩子写
      // `String(record.total)` 进 `json_set`、CSV 导入了一列算坏的数),而那一条已经在这个
      // 文件里付过一次代价了。逐字比这三种拼法,不去问「这串东西是不是一个数」:一个日期列里
      // 有人手写的 `下周三`、`2026-13-45` 也不是数,而那两个必须继续原样印出去 —— 兜底的整个
      // 意义就是把错得看得见的值交给读者。
      const text = String(value);
      return text === 'NaN' || text === 'Infinity' || text === '-Infinity' ? emptyValue : text;
    }
    return normalized === 'date' ? parsed.toLocaleDateString(locale) : dateTimeFormat(locale).format(parsed);
  }
  return String(value);
}

// The formatter for one entity's fields, keyed by field name.
//
// `entityFields(entity)` from `@/business` returns the declared fields; hand them here
// and every column formats by what it *is*. A name this does not know formats as text,
// which is the safe direction: an unstyled number reads as a number, and `¥NaN` does
// not read as anything.
export function recordValueFormatter(
  fields: readonly RecordField[],
  options: { emptyValue?: string; locale?: string; currency?: string } = {},
) {
  const byName = new Map(fields.map(field => [field.name, field]));
  const locale = options.locale ?? String(CONTRACT.locale ?? 'zh-CN');
  return (name: string, value: unknown) => {
    const field = byName.get(name);
    return formatFieldValue(value, {
      ...options,
      type: field?.type ?? '',
      ...(plainNumberField(field) ? { grouping: false } : {}),
      // 调用方明说的优先,然后是这一列自己声明的,最后才是产品级/地区惯例。
      currency: options.currency ?? fieldCurrency(field, locale) ?? undefined,
    });
  };
}

export function RecordFields({
  fields, record, renderValue, emptyValue = '—', className, rowClassName,
}: RecordFieldsProps) {
  return (
    // Three fixes to one list, all of them visible on any record dialog:
    //
    // 1. The label column was a flat `10rem`. A label longer than that wrapped to two or
    //    three lines while the value beside it sat on one — and a label is routinely long
    //    here, because a bilingual pack labels its fields `Template file / ملف القالب`.
    //    `fit-content(12rem)` sizes the column to the longest label present and no wider,
    //    so 流水号 / 支付状态 sit next to their values instead of across 130px of gap,
    //    while `Template file / ملف القالب` still gets 12rem before it wraps. `minmax()`
    //    was tried first and is wrong here: it resolves to its own maximum whenever the
    //    row has spare width, so every dialog took the full 12rem whatever it held —
    //    measured at 192px on a four-field record whose longest label is three characters.
    //
    // 2. Label and value were both `text-sm` differing only in colour, so a record read as
    //    one grey-and-black paragraph in two columns rather than as fields. The value is
    //    the content — it takes `text-foreground font-medium`, and the label stays quiet.
    //    That contrast is what a reader scans down; colour alone does not carry it.
    //
    // 3. `gap-y-3` was hardcoded, like every other spacing in the renderer before
    //    `design-system.ts` began mapping them. Same floor-plus-token form used there, so
    //    a `compact` pack (309 of the 416) tightens and an `airy` one breathes, without
    //    this list ever collapsing below a legible rhythm.
    //
    // The row `<div className="contents">` stays: it carries `rowClassName` and keeps
    // `dt`/`dd` as direct grid children, which is what puts them on one line.
    <dl
      className={cn(
        // `minmax(0,1fr)` on both breakpoints, not `1fr` / no template: a grid track's default
        // minimum is the content's min-content width, and one unbreakable value -- a JSON
        // string, a URL, a 200-character SMS body -- widens the whole list past the viewport.
        // Measured at 320px on a detail page: every dt/dd ended at 346px. `break-words`
        // alone cannot help a track that was never constrained.
        'grid grid-cols-[minmax(0,1fr)] gap-x-[max(1rem,var(--business-space-inline,1.5rem))]',
        'gap-y-[max(0.625rem,var(--business-space-inline,0.75rem))]',
        'sm:grid-cols-[fit-content(12rem)_minmax(0,1fr)]',
        className,
      )}
    >
      {fields.map(field => (
        <div key={field.name} className={cn('contents', rowClassName)}>
          {/* `self-start`. `contents` makes the `dt` a direct grid item, and a grid item
              stretches to its row — so a label sat in a box as tall as whatever stood
              beside it. Invisible while every value is one line of text, and not
              invisible at all once one is not: measured on a generated coffee product,
              主图 rendered a 28x19 text rect inside a 56x80 `dt`, because the `dd` beside
              it holds a 112x80 thumbnail. The CJK label column is `fit-content` of four
              characters, so the box is 56px wide and 80px tall and browser QA reads it as
              text set one character per line — `business-content-wraps-per-character` on
              every detail page whose record carries a picture, on text that was never
              wrapped. Shrinking the box to its own line changes nothing about where the
              label paints (grid items are top-aligned by their text either way) and
              leaves the label describing itself rather than its neighbour. */}
          <dt
            data-field-name={field.name}
            className="self-start text-sm leading-6 text-muted-foreground"
          >
            {field.label}
          </dt>
          {/* 钱在这张表里比它旁边那些值重一号。同一条规则在看板卡与画廊卡上已经写了很久,
              连论证一起(「一张收款记录卡上,金额和它旁边的收款时间一样大,六行没有主次」)——
              详情弹窗是第三个面,一直没接上:一张订单的详情里 `¥244.00` 和 `订单号` 同粗同号。
              用 `MONEY_TYPES` 不是 `NUMERIC_TYPES`:把数量、评分、时长一起提上来,等于把毛病
              原样放大一号。 */}
          <dd
            data-field-value={field.name}
            className={cn(
              'min-w-0 text-sm leading-6 font-medium text-foreground break-words [overflow-wrap:anywhere]',
              MONEY_TYPES.has(String(field.type ?? '').toLowerCase()) && 'text-base font-semibold tabular-nums',
            )}
          >
            {renderValue
              ? renderValue(field, record[field.name])
              : formatFieldValue(record[field.name], {
                type: field.type,
                ...(plainNumberField(field) ? { grouping: false } : {}),
                emptyValue,
                ...(field.currency ? { currency: field.currency } : {}),
              })}
          </dd>
        </div>
      ))}
    </dl>
  );
}
