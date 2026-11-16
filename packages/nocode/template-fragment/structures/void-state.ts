// 被撤销的记录不该算进钱里。
//
// 一份交付的土耳其经销商销售系统被验收记成 major 缺陷:「取消已经落库,显示的总额没变」——
// SAL-EVAL-001 改成 İptal edildi、取消计数加了一,列表顶上那条 ₺838,870 一动不动。同一份评审
// 的 D6 拿了 0.00,要求是「让条目合计、付款、销售状态、取消和营收成为同一个服务端事务不变量」。
// 这个文件答的是其中最小、也最看得见的那一半:一个营收数字里不该混着已经取消的单。
//
// **判据来自产品自己的词表,不是一张英文清单。** `stateLabel` 把 `cancelled` 这样的规范槽位
// 翻成产品自己的说法(土耳其语产品里是 `İptal edildi`),所以把每个作废槽位正过来翻一遍,就
// 同时认得两种存法:存英文 slug 的(语料里 106 个状态机就是这么存的)和存本地化词的(derive
// authored 的产品这么存)。没有第三张表要维护,也不会因为多一种语言而漏掉。
//
// 语料标定(417 个包):882 个状态机里 106 个(12%)含作废态;金额列与作废态落在同一实体上的
// 包 10 个(2%)。命中率低不是不做的理由 —— 不命中时这整段是空操作,命中时它是一个错的营收
// 数字。反过来也成立:正因为只有 2%,它不该是一道门。

/** 归一化:`in-progress` / `in_progress` / `InProgress` 是同一个词的三种写法。 */
const norm = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/[\s_-]+/gu, '');

/**
 * 「这条记录没有发生」的那些规范槽位。
 *
 * 收得住的原则:一个落到这些状态里的记录,它那一行钱**不该**再被当成收入。所以
 * `failed` 不在里面 —— 一个失败的工单可能照样发生了成本,那是另一件事;而 `lost`
 * (丢掉的商机)、`returned`/`refunded`(退货退款)在里面,它们的共同点是钱回去了或者
 * 从来没进来。
 *
 * `expired` / `archived` / `closed` 也不在:过期的优惠券和归档的订单都可能是真实发生过的
 * 交易,把它们从合计里拿掉是另一个方向的错。
 */
export const VOID_SLUGS: readonly string[] = [
  'cancelled', 'canceled', 'void', 'invalid', 'terminated', 'rejected', 'refunded', 'returned', 'lost',
];

/**
 * 这个状态机声明的状态里,哪些是作废态。
 *
 * `label` 传进来而不是在这里 import —— `stateLabel` 住在模板的 `@/business` 里,而这个文件
 * 要能被 `node --test` 直接导入跑真实断言(和 `command-availability.ts` 同一个理由)。
 * 调用方传 `stateLabel`,测试传一张自己的表。
 */
export function voidStatesAmong(
  states: readonly string[],
  label: (value: string) => string,
): ReadonlySet<string> {
  // 每个作废槽位的两种可能写法:槽位本身,和产品自己的说法。
  const spellings = new Set<string>();
  for (const slug of VOID_SLUGS) {
    spellings.add(norm(slug));
    try { spellings.add(norm(label(slug))); } catch { /* 词表答不上就只认槽位 */ }
  }
  const found = new Set<string>();
  for (const state of states) {
    if (spellings.has(norm(state))) found.add(state);
  }
  return found;
}

/**
 * 把作废掉的那些记录从一组记录里拿掉。
 *
 * 没有状态字段、或者这个状态机根本没有作废态时原样返回 —— 这是 88% 的情况,而在那些产品上
 * 这个函数必须什么都不做,包括不复制数组。
 */
export function withoutVoided<T extends Record<string, unknown>>(
  records: readonly T[],
  stateField: string | null | undefined,
  voided: ReadonlySet<string>,
): readonly T[] {
  if (!stateField || voided.size === 0) return records;
  const normalized = new Set([...voided].map(norm));
  return records.filter(record => !normalized.has(norm(record[stateField])));
}
