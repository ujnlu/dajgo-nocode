// 一份控制台的首页应该先回答「今天该我处理什么」,而这个渲染器此前回答的是「各有多少条」。
//
// 一份交付的 HR 控制台把首屏最大的一块给了经营日历,五张等权数量卡并列,下面再重复一遍
// 实体列表。验收判「首页业务价值 7/20」「招聘闭环表达 7/15」「操作安全与效率 0/5」,
// 三条指的是同一件事:HR 经理要先看到待审批职位、逾期未提交评价、待发放 Offer,
// 而这一页一样都处理不了 —— 「五张 KPI 权重相同,无法判断今天应该先处理什么」。
//
// 判据只能来自契约自己,不能靠状态的字面意思:
//
//   **终态 = 没有任何一条 transition 把它写在 `from` 里的状态。** 走到这里就结束了,
//   没人再欠什么。其余状态都是「还停在半路」—— 它们之所以还有出边,正因为还有人要动它。
//
// 这比按标签猜「待/待审批/pending」可靠:标签是产品自己的话,各行各业各写各的,而出边是
// 状态机自己声明的结构。语料里六百多台机器都能这么读,一个中文词表都不需要。
//
// 逾期是第二半:一条停在非终态、而它自己的日期字段已经过去了。面试排在上周却还没提交评价,
// 就是这一条。没有日期字段的实体没有逾期可言,那就不报 —— 不拿 `updatedAt` 顶替,理由与
// `bucketsFor` 拒绝拿它画趋势是同一条:写库时间不是业务时间。

export type QueueRow = {
  readonly state: string;
  readonly count: number;
  readonly overdue: number;
};

// 逾期只对**期限**成立。
//
// `pendingQueues` 拿 `dateField` 跟此刻比大小,所以喂给它哪一列决定了这个数字是不是真的。
// 上一版喂的是「实体第一个日期字段」,而就诊日期、付款日期、出生日期在过去是常态 —— 一份
// 交付的实验室控制台因此把 Active 患者和 Posted 付款整列标成逾期,验收判「通用逻辑标记
// overdue,业务含义错误」。
//
// 词表认的是「有人承诺过的时间点」,而且这些词是请求自己写下来的。认不出来就返回 null,
// 那条队列只报在办条数 —— 少一个数字,好过一个反着的数字。
//
// 语料标定(416 包、1168 台状态机):679 台的实体有日期字段,306 台有真正的期限列。那 306
// 台的逾期数不变,另外 373 台此前报的是拿发生时间当期限算出来的。命中的 70 种列名逐个看过,
// 全是承诺:截止日期 ×184、预约日期 ×22、计划日期 ×20、SLA 到期、有效期、deadline、
// expiresAt、validUntil。落在外面的也逐个看过,全是记时:生效日期 ×70、期望日期 ×54、
// 开始日期、提交时间、更新时间、出险日期。没有一处子串碰撞 —— 这是 `发生日期` 那一课
// 要求先看一遍再定的(见 month-window.ts 的 `SUBJECT_DATE`)。
const DUE_DATE
  = /due|deadline|expir|expect|scheduled|planned|target|到期|截止|期限|预计|计划|预约|有效期/iu;

/** 这个字段是不是一个期限 —— 名字或标签由请求自己说出口。 */
export function isDueDate(field: { name: string; label?: string }): boolean {
  return DUE_DATE.test(`${field.name} ${field.label ?? ''}`);
}

/** 这批字段里用来判逾期的那一列,没有期限列就是 `null`。 */
export function dueDateFieldOf(
  fields: readonly { name: string; label?: string; type?: string }[],
  isDate: (type?: string) => boolean,
): string | null {
  return fields.find(field => isDate(field.type) && isDueDate(field))?.name ?? null;
}

/** 这台状态机的终态:没有任何一条边从它出发。 */
export function terminalStates(
  machine: { states: readonly string[]; transitions: readonly { from: readonly string[] }[] },
): Set<string> {
  const departing = new Set<string>();
  for (const transition of machine.transitions ?? []) {
    for (const state of transition.from ?? []) departing.add(state);
  }
  return new Set((machine.states ?? []).filter(state => !departing.has(state)));
}

/**
 * 还停在半路的行,按状态分组,多的在前。
 *
 * `dateField` 给了就顺带算逾期;给 `null` 就只数在办的。`now` 显式传入,不在这里读时钟 ——
 * 这样它才跑得了测试,也不会在两次渲染之间给出两个答案。
 */
export function pendingQueues(
  machine: {
    field: string;
    states: readonly string[];
    transitions: readonly { from: readonly string[] }[];
  },
  records: readonly Record<string, unknown>[],
  dateField: string | null,
  now: number,
): QueueRow[] {
  const terminal = terminalStates(machine);
  const rows = new Map<string, { count: number; overdue: number }>();
  for (const record of records) {
    const state = String(record[machine.field] ?? '').trim();
    if (!state || terminal.has(state)) continue;
    const row = rows.get(state) ?? { count: 0, overdue: 0 };
    row.count += 1;
    if (dateField) {
      const at = Date.parse(String(record[dateField] ?? ''));
      if (Number.isFinite(at) && at < now) row.overdue += 1;
    }
    rows.set(state, row);
  }
  return [...rows.entries()]
    .map(([state, row]) => ({ state, ...row }))
    // 逾期的排在前面 —— 这一块存在的理由就是「先处理哪个」,而逾期就是那个答案。
    // 同样逾期时多的在前;再同就按状态机自己声明的顺序,不看迭代顺序。
    .sort((a, b) => b.overdue - a.overdue
      || b.count - a.count
      || machine.states.indexOf(a.state) - machine.states.indexOf(b.state));
}

/**
 * 库里已经有、但缺了它自己声明为必填的值的行。
 *
 * 验收要「数据完整性告警」,举的例子是「2 条 Offer 阶段投递未关联 Offer」。那一条是领域断言
 * (契约没说 Offer 阶段就一定有 Offer),只能写在 `business-rules.ts` 里。**契约自己说得出口的
 * 那一半是这条**:字段上写着 `required`,而行上是空的。
 *
 * 这不是假想。种子里答不上来的非必填字段被有意留空,而没有人检查过「声明的必填列是不是
 * 每行都有值」—— 结果是一整列破折号,而每一道静态门都是绿的:它们量的是产品对不对得上契约,
 * 不是行对不对得上契约。
 *
 * 空的定义只认三种:`undefined`、`null`、去空白后的空串。`0` 和 `false` 是值。
 */
export function incompleteRows(
  fields: readonly { name: string; label?: string; required?: boolean }[],
  records: readonly Record<string, unknown>[],
): { field: string; label: string; count: number }[] {
  const blank = (value: unknown) => value === undefined || value === null
    || (typeof value === 'string' && value.trim() === '');
  return fields
    .filter(field => field.required === true)
    .map(field => ({
      field: field.name,
      label: field.label ?? field.name,
      count: records.filter(record => blank(record[field.name])).length,
    }))
    .filter(row => row.count > 0)
    .sort((a, b) => b.count - a.count);
}
