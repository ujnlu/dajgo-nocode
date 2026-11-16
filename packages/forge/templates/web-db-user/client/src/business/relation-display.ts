// 一个关系列印出来是什么。
//
// 存的和读的不是一回事,而这个产品**同一列里存着两种东西**:表单写进去的是目标记录的 id,
// 而种子写进去的是目标的标识值 —— `DomainActor.subjectIdentity` 的注释把这件事说得很清楚
// (「关系字段存哪一个由那条记录的来历决定」),服务端两种都读得到。
//
// 客户端没有任何一个函数做这件事。`useRelationOptions` 建的是**表单选择器**用的
// `{id, label}`,`useRelationLabelSources` 把原始行丢给页面,把映射留给作者 —— 于是每一个
// 生成产品都要自己写一遍那段映射,而写漏的那一次就是评审看见的样子:
//
//   「新建供应商付款在列表中显示 initial-supplier-1 而非 Baghdad Central Lab 标签」
//
// 种子行印着名字、新建的行印着内部 id,同一列同一页 —— 而这不是「关系没连上」,是连上了、
// 没人把它翻回人话。与 `availableCommands` 同一类:事实取到了,解析留给作者,作者做不对。
//
// 规则按**能证实**的顺序来,证不出来就把原值还回去 —— 一个读不到目标实体的角色看见原值,
// 好过看见一个空格,因为空格和「这一行没填」长得一模一样。

import type { DomainRecord } from './types';

export type RelationTarget = {
  /** 目标实体里当作名字的那一列。`displayFieldNameOf(entity)` 的答案。 */
  readonly displayField: string;
  /** 目标实体自己声明的标识列,当它和 `displayField` 不是同一列时。 */
  readonly primaryField?: string;
  readonly rows: readonly DomainRecord[];
};

/**
 * 这个关系值读出来是什么。
 *
 * 三步,按能证实的顺序:
 *   1. 它是某一行的 `id` —— 表单写进去的那种。印那一行的名字。
 *   2. 它是某一行的标识值(`primaryField`)—— 一份按业务编号互相引用的契约写的那种。
 *   3. 它**已经**是某一行的名字 —— 种子写进去的那种。原样印,而不是再翻一次。
 *
 * 都不是就把原值还回去。空值还空值:`—` 由渲染那一格的地方决定,这里不替它做主。
 */
export function relationLabel(value: unknown, target: RelationTarget | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  const text = String(value);
  if (!target) return text;
  const { displayField, primaryField, rows } = target;
  const nameOf = (row: DomainRecord) => {
    const named = displayField ? row[displayField] : null;
    return named === null || named === undefined || named === '' ? null : String(named);
  };
  const byId = rows.find(row => String(row.id) === text);
  if (byId) return nameOf(byId) ?? text;
  if (primaryField && primaryField !== displayField) {
    const byIdentity = rows.find(row => String(row[primaryField] ?? '') === text);
    if (byIdentity) return nameOf(byIdentity) ?? text;
  }
  // 已经是名字了。查一遍而不是直接返回,是为了把「碰巧等于某一行的名字」和「谁也不是」
  // 分开 —— 后者要原样还回去,因为它可能是一条这个角色读不到的记录。
  if (rows.some(row => nameOf(row) === text)) return text;
  return text;
}

/**
 * 一条关系值指着的那一行,给需要的不只是名字的调用方 —— 一个跳到目标记录的链接需要它的 `id`,
 * 而存进去的可能是标识值。
 *
 * 找不到就是 null。这不是错误:目标可能是一条这个角色读不到的记录,而那正是服务端该拒绝的
 * 那件事,不是这里该猜的。
 */
export function relationRow(
  value: unknown,
  target: RelationTarget | null | undefined,
): DomainRecord | null {
  if (value === null || value === undefined || value === '' || !target) return null;
  const text = String(value);
  const { displayField, primaryField, rows } = target;
  return rows.find(row => String(row.id) === text)
    ?? (primaryField ? rows.find(row => String(row[primaryField] ?? '') === text) : undefined)
    ?? rows.find(row => String(row[displayField] ?? '') === text)
    ?? null;
}
