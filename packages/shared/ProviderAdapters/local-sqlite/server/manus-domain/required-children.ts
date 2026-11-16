import type { DomainEntity } from './types';

/**
 * 一条记录往前走之前,契约要求它先有的那些子记录。
 *
 * 一份土耳其经销商销售交付被判 blocker:「一笔 ₺140,000 的待处理销售,不带任何销售条目和付款
 * 就保存下来了」—— 复现路径是 `New Sale → 填 SAL-EVAL-001 和 ₺140,000 → 直接保存 → 读回
 * "Gönderildi." 与 Beklemede`。金额写在单头上,而那笔钱由哪些条目组成、收没收到,库里一条都
 * 没有。同一份评审的 D6 拿了 0.00,判词是「让条目合计、付款、销售状态、取消和营收成为同一个
 * 服务端事务不变量」,这是其中最外层的那一条。
 *
 * **校验点是推进,不是创建。** 子记录要引用父记录,所以创建那一刻它们不可能存在 —— 一张没有
 * 条目的草稿是对的,一张没有条目的**已提交**销售不是。契约里区分这两者的东西只有状态机。
 *
 * **关闭态例外,而这不是一个特例是这条规则的一半。** 一张填错了的空草稿必须始终能作废;如果
 * 「作废」也要先补齐条目,那这道校验就变成了一个没有出口的房间。判据用的是 `closed-record.ts`
 * 已经算好的那一份 —— 一个没有任何出边的终态 —— 所以「往前」和「收摊」由同一处定义,不会
 * 各说各话。
 *
 * 声明而不是推断:一个 `Sale` 需要 `SaleItem`,而一个 `Article` 不需要 `Comment`,两者在契约里
 * 是同一个形状(一个入向关系)。差别只在业务,推不出来 —— 和 `derived`、`filledBy` 同一条理由。
 */
export type ChildRequirement = {
  /** 子实体名。 */
  readonly entity: string;
  /** 子实体上指回这个父实体的那个关系字段。 */
  readonly via: string;
  /** 至少要有几条。缺省 1 —— 「至少有一条」是这个键存在的全部理由。 */
  readonly min?: number;
};

export function requirementsOf(entity: Pick<DomainEntity, 'name'> & { requiresChildren?: unknown }): ChildRequirement[] {
  const given = (entity as { requiresChildren?: unknown }).requiresChildren;
  if (!Array.isArray(given)) return [];
  const found: ChildRequirement[] = [];
  for (const item of given) {
    if (!item || typeof item !== 'object') continue;
    const { entity: child, via, min } = item as Record<string, unknown>;
    if (typeof child !== 'string' || !child) continue;
    if (typeof via !== 'string' || !via) continue;
    // 读不懂的 `min` 当作没写,和 `rollupsOf` 对其它键同一条:一个被误读成 0 的下限等于没有下限。
    const floor = typeof min === 'number' && Number.isFinite(min) && min > 0 ? Math.floor(min) : 1;
    found.push({ entity: child, via, min: floor });
  }
  return found;
}

/** 一个父记录的两种身份 —— 表单存的是行 id,`fixtures --apply` 存的是标识串。 */
function parentKeys(record: Record<string, unknown>, primaryField: string): string[] {
  return [record.id, record[primaryField]]
    .map(value => String(value ?? '').trim())
    .filter(value => value !== '');
}

/**
 * 这次推进缺的那些子记录,一条一句。空数组表示可以走。
 *
 * `rowsOf` 由调用方给 —— 这个文件不碰数据库,于是它可以被 `node --test` 直接导入,而这条规则
 * 的每一种走法都能用几行假数据跑出来。
 */
export function missingChildren(
  parent: Record<string, unknown>,
  primaryField: string,
  requirements: readonly ChildRequirement[],
  rowsOf: (entity: string) => readonly Record<string, unknown>[],
  label: (entity: string) => string,
): string[] {
  const keys = new Set(parentKeys(parent, primaryField));
  if (keys.size === 0) return [];
  const problems: string[] = [];
  for (const requirement of requirements) {
    const held = rowsOf(requirement.entity)
      .filter(row => keys.has(String(row[requirement.via] ?? '').trim())).length;
    const floor = requirement.min ?? 1;
    if (held < floor) {
      problems.push(`${label(requirement.entity)}: ${held}/${floor}`);
    }
  }
  return problems;
}

/**
 * 这次推进要不要查。关闭态放行 —— 见文件顶上那一段。
 *
 * 关闭态由调用方算好传进来,而不是在这里 import `closed-record` —— 「关闭」仍然只有那一处定义,
 * 而这个文件因此不依赖任何兄弟模块,可以被 `node --test` 直接导入跑真实断言。运行时的
 * `import './closed-record'` 是无后缀的(打包器的写法),Node 的 ESM 解析器认不了。
 */
export function requirementApplies(closedStates: ReadonlySet<string>, to: string): boolean {
  return !closedStates.has(to);
}
