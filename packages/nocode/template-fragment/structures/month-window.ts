// The month arithmetic, with no React and no contract in it.
//
// Split out of `month-scope.tsx` for the reason `trend-series.ts` and
// `measure-additivity.ts` are separate from the components that draw them: a plain `.ts`
// module whose imports are type-only can be imported by `node --test` directly, so the
// rules below are checked by running them rather than by a regular expression over their
// own source. What hides in this file is exactly the kind of thing a regex cannot see —
// a tie broken the wrong way, a month boundary off by one, an unparseable date counted as
// present — and `openingMonth` in particular decides which month every dashboard and every
// schedule in 416 packs opens on.

/** Months since year 0, so two dates in the same month compare equal. */
export const monthKeyOf = (date: Date) => date.getFullYear() * 12 + date.getMonth();

export const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);

export const shiftMonth = (month: Date, by: number) =>
  new Date(month.getFullYear(), month.getMonth() + by, 1);

export const isCurrentMonth = (month: Date, now: Date = new Date()) =>
  monthKeyOf(month) === monthKeyOf(now);

/**
 * A field value as a date, or `null` when it is not one.
 *
 * `''` and `null` are absent rather than 1970: `new Date('')` is Invalid, but
 * `new Date(null)` is the epoch, and an entity whose date field is empty on every row
 * would otherwise report a January 1970 as its busiest month and open the page there.
 */
export function dateOf(value: unknown): Date | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = new Date(String(value));
  if (!Number.isNaN(parsed.getTime())) return parsed;
  return periodOf(value);
}

// A month written as a month: `2026-01`, `2026/1`, `2026年1月`, `2025 · 1月`.
//
// `new Date` already reads the first two and reads neither of the last, which is the half
// of this that matters — a request written in Chinese stores its periods in Chinese. The
// pattern is explicit rather than a second `new Date` attempt because the engine's own
// fallbacks are worse than nothing here: `new Date('202601')` is the year **202601**, and a
// column of those would put every record 200,000 years from now and empty every month.
//
// `·` is in the separator class because `nocode data` puts it there. A monthly ledger
// arrives as two files, one per year, each holding 月份 = 1…12, and the documented way to
// tell them apart is an `identityColumns` of `[year, 月份]` joined by the default
// `identityJoin` — `attachment-data.md` spells the result out as `2025 · 1月` and
// `2026 · 1月`. So the skill's own recipe for the one entity that *is* a timeline produced
// the one period shape this function refused, and the product it produced had no month
// filter and no trend on a ledger whose whole subject is months. Measured on a delivered
// 行政运营 console: 32 月度费用 rows, `MonthlyExpense.period` holding `2026 · 1`,
// `timelineFieldOf` finding nothing, `TrendCard` drawing nothing, and an acceptance review
// scoring 「首页缺少真正的趋势可视化」 for it.
const A_MONTH_LITERAL = /^\s*(\d{4})\s*[-/年.·]\s*(\d{1,2})\s*月?\s*$/u;

/**
 * A month-precision value as the first of that month, or `null`.
 *
 * Month precision is the whole point: a value that names a month names no day, which is
 * why `MonthGridBand` does not accept one. A grid places records on the 12th; a column
 * that says 2026年1月 would place a year of them on the 1st.
 */
export function periodOf(value: unknown): Date | null {
  // A decimal amount can look like YYYY.MM after String coercion. Month literals
  // are text; numeric values have no month semantics without a declared date field.
  if (typeof value !== 'string' || value === '') return null;
  const matched = A_MONTH_LITERAL.exec(value);
  if (!matched) return null;
  const month = Number(matched[2]);
  if (!(month >= 1 && month <= 12)) return null;
  return new Date(Number(matched[1]), month - 1, 1);
}

// How much of a column has to parse as a month before the column *is* the entity's period.
// A ledger whose 备注 happens to hold 「2025-03 补录」 on one row of two hundred is not a
// timeline; a 月份 column is month-shaped on every row that has a value at all. Two thirds
// leaves room for the blank tail a spreadsheet import carries without admitting a column
// that is month-shaped by accident.
const PERIOD_MAJORITY = 2 / 3;

/**
 * Whether `field` holds this entity's period, read off the values rather than the type.
 *
 * The type is what a payload got wrong: a 月份 column holding `2026-01` is `text`, because
 * that is what it is, and every surface that asks `isDateField(field.type)` therefore
 * cannot see the one column the entity is organised by. On a delivered cost console that
 * cost the月份 filter (the tiles read 全部 while the lists below moved) and the trend
 * (`TrendCard` requires a timeline and found none), and an acceptance review recorded both:
 * 「月份筛选只影响部分数据」 and 「月份字段被建模为普通文本，趋势组件无法识别」.
 *
 * This recognizes text values only. Callers selecting a declared field must also check
 * its type: a currency stored as the string "2041.01" is still an amount, not a month.
 */
export function isPeriodColumn(
  records: readonly Record<string, unknown>[], field: string,
): boolean {
  let present = 0;
  let months = 0;
  for (const record of records) {
    const value = record[field];
    if (value === null || value === undefined || value === '') continue;
    present += 1;
    if (periodOf(value) !== null) months += 1;
  }
  return present > 0 && months / present >= PERIOD_MAJORITY;
}

/**
 * The month a surface opens on: this one if anything is in it, otherwise the busiest.
 *
 * Both clauses are load-bearing. "This month" is the question a console or a schedule is
 * opened to answer, and a page that opens on a month with nothing in it reads as a broken
 * page rather than as a quiet month. The fallback is the busiest rather than the first
 * because the first is whatever order the API answered in — the primitive's own default,
 * which had a schedule holding a year of records opening on an arbitrary month and two
 * loads of the same page disagreeing.
 *
 * **Ties go to the most recent month**, and the tie-break is what keeps it deterministic:
 * `Map` iterates in insertion order, so a tie resolved by "whichever I saw first" is
 * resolved by the API's ordering all over again. Either direction settles that; which one
 * is a separate question, and the first answer here was the wrong one.
 *
 * A seeded product is the case where ties are the *norm* rather than the exception: every
 * month holds one or two records, so the counts are equal and the tie-break decides the
 * page outright. Measured on a scaffolded cost console whose four expense rows landed in
 * four distinct months — the home page opened on the **oldest** of them, every figure on it
 * read 0, and the composition band refused to draw for want of two non-zero parts. A
 * console is opened to ask what is happening now; when nothing is happening this month, the
 * useful answer is the last month something did, not the first.
 */
export function openingMonth(dates: readonly (Date | null)[], now: Date = new Date()): Date {
  const present = dates.filter((date): date is Date => date !== null);
  const here = monthKeyOf(now);
  if (present.some(date => monthKeyOf(date) === here)) return startOfMonth(now);
  const counts = new Map<number, number>();
  for (const date of present) {
    const key = monthKeyOf(date);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  let best: number | null = null;
  let bestCount = 0;
  for (const [key, count] of counts) {
    if (best === null || count > bestCount || (count === bestCount && key > best)) {
      best = key;
      bestCount = count;
    }
  }
  return best === null ? startOfMonth(now) : new Date(Math.floor(best / 12), best % 12, 1);
}

/**
 * The records whose `field` falls in `month`.
 *
 * A row whose date is absent or unparseable is **out**, not in: it has no month, and
 * counting it in whichever month happens to be selected would make the same row appear in
 * all twelve.
 */
export function recordsInMonth<T extends Record<string, unknown>>(
  records: readonly T[], field: string, month: Date,
): readonly T[] {
  const want = monthKeyOf(month);
  return records.filter(record => {
    const at = dateOf(record[field]);
    return at !== null && monthKeyOf(at) === want;
  });
}

/** Records excluded from every month still need a visible way to be inspected. */
export function recordsWithoutDate<T extends Record<string, unknown>>(
  records: readonly T[], field: string,
): readonly T[] {
  return records.filter(record => dateOf(record[field]) === null);
}

/**
 * 一个被月份限定、却读到 0 的面板,还欠读者的两个事实:一共有几条,以及它们在哪个月。
 *
 * 与 `openingMonth` 用同一批日期、同一个函数,所以卡片说的「最多的一个月」与月份切换器
 * 会停在的那个月不可能对不上。`null` = 没什么可补充的(它真的一条都没有)。
 *
 * 成因见 `month-scope.tsx` 的 `emptyMonthNote`:一份交付的 HR 首页在 8 月同时显示
 * 「面试 0」和「面试中 3」,两个数都对 —— 面试是排程类实体,种子有意排到了未来的月份。
 */
export function emptyMonthDetail(
  dates: readonly (Date | null)[],
): { total: number; month: string | null } | null {
  const present = dates.filter((date): date is Date => date !== null);
  if (dates.length === 0) return null;
  if (present.length === 0) return { total: dates.length, month: null };
  const busiest = openingMonth(present);
  return {
    total: dates.length,
    month: `${busiest.getFullYear()}-${String(busiest.getMonth() + 1).padStart(2, '0')}`,
  };
}

// 一个出生日期是关于这个人的事实,不是关于这条记录发生在什么时候。
//
// `scopingFieldOf` 取的是实体**第一个**声明出来的日期字段,在一份名册上那就是作者先写了
// 哪一个。一份交付的实验室控制台把 `dateOfBirth` 写在 `visitDate` 前面,于是月份条按出生
// 月份筛患者:首页在八月数出 0 位患者,旁边的患者页列着十二条八月就诊,验收把这一对读成
// 「工作台核心数字错误」。`TrendCard` 画的是同一列,所以这台控制台唯一的时间序列是一张
// 出生年份直方图。
//
// 刻意收窄:只降出生日期,而且只在这个实体还有别的日期可退时才降 —— 唯一的日期列就是出生
// 日期的实体照旧按它走,因为一份只有一个日期列的名册,「筛得怪」也好过「根本没有月份」。
// 语料标定(416 包):983 个实体声明了日期字段,这条规则改变其中 2 个的答案,两个都是人员
// 名册、第二个日期都是那件事本身。它不是一套「哪个日期更重要」的通论,它只挑出那一个
// 永远不会是记录自身时间的日期。
// 词表和 `fixtures.mjs` 的 `BIRTH_DATE` 逐字相同,而且必须相同 —— 那一条是标定过的,
// 这一条不是。两个排除项都是它买回来的:`生日宴` 是一场宴会不是一个生日;而 `发`**`生日`**`期`
// 里的「生日」是「发生」的尾字接上「日期」的首字,一次子串碰撞 —— 一份人员成本台账因此把
// 发生日期判成出生日期,首页开在 1981 年 3 月、四张瓦片全印 ¥0.00,而每一道静态门都是绿的。
// 这里要是漏掉那两个字符,同一件事会在月份范围上再发生一次,而且发生在同一种页面上。
//
// 两处各写一份是被迫的:`fixtures.mjs` 是构建脚本,这个文件要编译进产物,谁也 import 不了谁。
// `month-scope-birth-date` 那条测试把两份拼写钉在一起,改了一处而没改另一处会红。
const SUBJECT_DATE
  = /出生|生日(?!宴|会|派对|蛋糕|套餐|活动|礼|期|程)|birth(?!day\s*(?:party|event))|dob|nascimento|nacimiento|naissance|geburt|nascita|doğum|dogum|生年月日|생년월일|誕生日/u;

// 第二张表:说的也是主体本身,但不是生日 —— 入职、加入。与 `SUBJECT_DATE` 分开写,是因为
// 那一张被 `fixtures.mjs` 的 `BIRTH_DATE` 逐字钉住(播种要把生日推回几十年前),而入职日期
// 不该被当成生日去播。在 416 个包上标定:第一个日期列是入职类的实体只有 4 个,词表里每一项
// 都能读出是哪条记录(入职日期 hireDate ×2、拟入职日期 onboardDate、加入时间 createdAt)。
const ATTRIBUTE_DATE = /入职|入司|hire|joindate|joinedat|加入日期|加入时间/u;

/** 这个日期字段说的是主体本身(生日、入职),而不是这条记录发生的时间。 */
export function isSubjectDate(field: { name: string; label?: string }): boolean {
  // 先小写再比,和 `fixtures.mjs` 的 `when` 一样 —— 词表没有 `i` 标志,靠的是这一步,
  // 少了它 `dateOfBirth` 的大写 B 就匹配不上。
  const key = `${field.label ?? ''} ${field.name}`.toLowerCase();
  return SUBJECT_DATE.test(key) || ATTRIBUTE_DATE.test(key);
}

/**
 * 一批日期列里该用来定位月份的那一条:避开主体属性;全是主体属性时**没有**这一条。
 *
 * 这里曾经退回第一条(「筛得怪好过没有月份」)。实测一份考勤台推翻了它:员工只有入职日期
 * 这一列,于是员工成了首页的月份锚,页面开在最近一次入职的 2024 年 3 月,考勤瓦片全 0;
 * 「员工人数」瓦片按入职月过滤后印 1,而名册页列着 12 个人 —— 验收拿这两个数字对表。
 * 一份名册没有「发生在哪个月」的事实,它的人数就不该被任何月份过滤;没有月份的名册,
 * 把月份锚让给页面上真有事件日期的那个实体。
 */
export function recordDateField<T extends { name: string; label?: string }>(
  dates: readonly T[],
): T | undefined {
  return dates.find(field => !isSubjectDate(field));
}

/**
 * 这个查询切的是**状态**，不是时间：一个队列在任何月份都是那个队列。
 *
 * 首页的指标瓦片把每个数字都按页面的月份过滤，而一张写着「逾期款项合计」的卡按月过滤出来
 * 的是「这个月到期的逾期款」——实测一份企业管理台首页：两条逾期应收全在上个月到期，瓦片印
 * 「—」外加一行「本月没有，全部共 1 条」，而账上欠着 R$34,800。欠款不看哪个月到期，待审批
 * 的采购订单也不看哪个月下的单：`where` 落在这个实体生命周期列上的查询，是在数**现在停在
 * 某个状态的行**，月份对它没有意义。这样的瓦片不进月份作用域，`windowSuffix` 会在标签旁
 * 写「全部」，与没有日期列的实体同一种说法。
 *
 * 只读投影出来的 `narrows`（`where` 切到的列名，`open-shell.mjs` 的 `narrowedColumns`），一个值
 * 都不看：判据是「切的是哪一列」。`where` 本身留在服务端。
 */
export function queryNarrowsLifecycle(
  queries: readonly { readonly id: string; readonly narrows?: readonly string[] }[] | undefined,
  machines: readonly { readonly entity: string; readonly field: string; readonly lifecycle?: boolean }[],
  entity: string,
  queryId: string | undefined,
): boolean {
  if (!queryId) return false;
  const query = (queries ?? []).find(candidate => candidate.id === queryId);
  const narrows = query?.narrows;
  if (!Array.isArray(narrows) || narrows.length === 0) return false;
  const machine = machines.find(candidate => candidate.entity === entity && candidate.lifecycle)
    ?? machines.find(candidate => candidate.entity === entity);
  if (!machine) return false;
  return narrows.includes(machine.field);
}
