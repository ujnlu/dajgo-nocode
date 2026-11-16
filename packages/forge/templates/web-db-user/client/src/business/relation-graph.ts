// 一条记录的上下游 —— 契约一直知道,而客户端从来读不出来。
//
// 关系是**单向声明**的:`Payment.patient -> Patient` 写在 Payment 上。所以从 Payment 走到
// Patient 是一次字段读取,而从 Patient 走到「这个病人的付款」需要把整份契约反过来看一遍 ——
// 而没有任何一个函数做这件事。`useRelationOptions` 顺着声明的方向找选项,`useRelationLabels`
// 顺着同一个方向翻名字,反方向一个读者都没有。
//
// 后果是一份实验室控制台的验收里权重最大的那几条:
//
//   「跨实体任务需自行寻找同名记录,缺少上下文交接」
//   「患者详情没有下一步测试/付款动作,付款详情也没有通往结果或对账的上下文链接」
//   「列表页主要通过全局侧栏切换实体,没有患者就诊流程进度或面包屑」
//   D1:「把现有独立 CRUD 实体连接为可核验的患者就诊交易链」
//
// 每一条读起来都像「产品设计得不好」,而它们是同一个缺口:**详情页画不出子记录,因为没有
// 人算过谁指着谁**。作者只能手写一遍那个反向查询,而一份 40 个实体的契约里没有人手写 40 次。
//
// 契约本身是够的。这个文件把它反过来读一次。

import type { AppContract, DomainRecord, FieldContract } from './types';

/** 一条指向本实体的关系:哪个实体、哪一列、那一列叫什么。 */
export type IncomingRelation = {
  /** 指过来的那个实体 —— 详情页上的一个「子记录」区块。 */
  readonly entity: string;
  readonly entityLabel: string;
  /** 那个实体上承载这条关系的列。 */
  readonly field: string;
  readonly fieldLabel: string;
};

/** 一条从本记录指出去的关系:上游是谁。面包屑往上走的就是它。 */
export type OutgoingRelation = {
  readonly field: string;
  readonly fieldLabel: string;
  readonly entity: string;
  readonly entityLabel: string;
};

type ContractLike = Pick<AppContract, 'entities'>;

function labelOfEntity(contract: ContractLike, name: string): string {
  return contract.entities.find(entity => entity.name === name)?.label ?? name;
}

function relationFields(fields: readonly FieldContract[]) {
  return fields.filter(field => field.type === 'relation' && field.relationEntity);
}

/**
 * 谁指着这个实体。详情页上「这条记录的下游」是哪几块。
 *
 * 按声明顺序,不排序:契约里字段的顺序是作者写下来的顺序,而一个按字母排的区块列表会把
 * 「结果」排在「付款」前面,读起来和这个业务的实际次序无关。
 */
export function incomingRelations(contract: ContractLike, entity: string): IncomingRelation[] {
  const incoming: IncomingRelation[] = [];
  for (const candidate of contract.entities) {
    // 自指的关系不算下游区块:一条记录的「父任务」列在它自己的详情页上是上游,不是子表。
    if (candidate.name === entity) continue;
    for (const field of relationFields(candidate.fields)) {
      if (String(field.relationEntity) !== entity) continue;
      incoming.push({
        entity: candidate.name,
        entityLabel: candidate.label,
        field: field.name,
        fieldLabel: field.label,
      });
    }
  }
  return incoming;
}

/** 这个实体指着谁。面包屑和「上下文交接」往上走的方向。 */
export function outgoingRelations(contract: ContractLike, entity: string): OutgoingRelation[] {
  const declared = contract.entities.find(candidate => candidate.name === entity);
  if (!declared) return [];
  return relationFields(declared.fields).map(field => ({
    field: field.name,
    fieldLabel: field.label,
    entity: String(field.relationEntity),
    entityLabel: labelOfEntity(contract, String(field.relationEntity)),
  }));
}

/**
 * 这些行里,哪些指着这一条记录。
 *
 * 判据和 `relationLabel` 是同一条,而且必须是同一条:关系列里存的可能是目标的 `id`(表单写的),
 * 也可能是目标的标识值(种子写的)。只比 `id` 会让种子行一条都匹配不上 —— 而种子行正是验收
 * 打开产品时看到的全部内容。
 */
export function recordsPointingAt(
  rows: readonly DomainRecord[],
  field: string,
  target: DomainRecord,
  identityField?: string | null,
): DomainRecord[] {
  const id = String(target.id);
  const identity = identityField ? target[identityField] : null;
  const identityText = identity === null || identity === undefined || identity === ''
    ? null
    : String(identity);
  return rows.filter(row => {
    const value = row[field];
    if (value === null || value === undefined || value === '') return false;
    const text = String(value);
    return text === id || (identityText !== null && text === identityText);
  });
}

/**
 * 这条链上离得最远的那一端还差几步 —— 一个实体一条关系都没有。
 *
 * 「实体很多但关系薄」是这份验收另外两条的原话(D1 要求「把现有独立 CRUD 实体连接为可核验的
 * 交易链」,D7 说「减少实体很多但关系薄的演示感」)。一个两个方向都没有关系的实体,在产品里
 * 就是一张自己活着的表:它进得去、出不来,任何跨实体的任务都要人自己去另一个列表里按名字找。
 *
 * 这是判断,不是修复:哪两个实体之间**应该**有关系,只有写请求的人答得上。
 */
export function isolatedEntities(contract: ContractLike): string[] {
  return contract.entities
    .filter(entity => relationFields(entity.fields).length === 0
      && incomingRelations(contract, entity.name).length === 0)
    .map(entity => entity.name);
}
