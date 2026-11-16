// 「这么多张表,彼此之间一条线都没有」。
//
// 关系机制整套都在:`type: "relation"` 的列、`RelationLabels`、`useRelationOptions`、
// 详情页的反向关联子面板,以及 `rollup` 的 `via` —— 父表上的合计要的就是子表那一列关系。
// 没有关系时,这些一律是够不着的死代码,而请求里那句「档案页汇总照护/服药/监测记录」
// 「合同关联老人档案」就落地成几张彼此独立的台账表。一份真实评分把它写成头一条扣分:
// 「跨模块联动缺失:76/83 个实体没有任何关联字段」。
//
// 标定过,面很窄:417 个出厂包里 1083/1470 个实体被某条关系提到(73.7%),而
// **≥6 个实体且联动率 <25% 的包只有 2/85**。所以这不是「大部分产品都这样」的常态,
// 是离群 —— `tob__smart-eldercare-platform` 8/78 正是其中之一,也正是被扣那一分的产品。
//
// report-only,而且**不看请求措辞**:少数几张互不相干的台账凑在一起是可以的产品决定,
// 而判据本身不需要请求来证 —— 一个实体连一条线都没有,rollup 就没有 `via`、详情页就没有
// 子面板、跨表汇总就无从谈起,这是从契约自己读得出来的。请求里那些「关联/汇总」的句子
// 只作为佐证附上,不作为触发条件:靠把请求名词对上实体名来触发,在这个仓库里已经错过太多次。
const MIN_ENTITIES = 6;
const MIN_LINKED_RATIO = 0.25;
const HINT = /(关联|挂到|归属|汇总|统一(?:查看|管理)|档案(?:页|中)?(?:汇总|集中)|一处查看|串联|联动|linked to|associated with|roll ?up|aggregat)/u;

function linkedNames(app) {
  const linked = new Set();
  for (const relation of (Array.isArray(app?.relations) ? app.relations : [])) {
    for (const key of ['from', 'to', 'entity', 'target', 'source', 'relationEntity']) {
      if (typeof relation?.[key] === 'string') linked.add(relation[key]);
    }
  }
  for (const entity of (Array.isArray(app?.entities) ? app.entities : [])) {
    for (const field of (Array.isArray(entity?.fields) ? entity.fields : [])) {
      if (field?.type === 'relation' || field?.relationEntity) {
        linked.add(entity?.name);
        // 被指向的那一张也算「有线」:关系是双向可读的,详情页的反向子面板就画在这一端。
        if (typeof field.relationEntity === 'string') linked.add(field.relationEntity);
      }
    }
  }
  linked.delete(undefined);
  return linked;
}

export function linkageCoverage(payload) {
  const app = payload?.app ?? payload ?? {};
  const entities = (Array.isArray(app.entities) ? app.entities : []).filter(entity => entity?.name);
  if (entities.length === 0) return null;
  const linked = linkedNames(app);
  const unlinked = entities.filter(entity => !linked.has(entity.name)).map(entity => entity.name);
  // 谁最像那个中心:被最多关系指到的那一张。名字不参与判断,只用来把建议落到实处。
  const inbound = new Map();
  for (const entity of entities) {
    for (const field of (Array.isArray(entity?.fields) ? entity.fields : [])) {
      if (typeof field?.relationEntity === 'string') {
        inbound.set(field.relationEntity, (inbound.get(field.relationEntity) ?? 0) + 1);
      }
    }
  }
  const hub = [...inbound.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;
  return {
    entities: entities.length,
    linked: entities.length - unlinked.length,
    ratio: (entities.length - unlinked.length) / entities.length,
    unlinked,
    hub,
  };
}

export function linkageGapFinding(payload, request = '') {
  const coverage = linkageCoverage(payload);
  if (!coverage) return null;
  if (coverage.entities < MIN_ENTITIES) return null;
  if (coverage.ratio >= MIN_LINKED_RATIO) return null;
  const asked = String(request ?? '').split(/\r?\n/u)
    .map(line => line.trim()).filter(line => HINT.test(line)).slice(0, 4);
  return {
    severity: 'warn',
    code: 'NOCODE_LINKAGE_ABSENT',
    detail: `${coverage.entities} 个实体里有 ${coverage.unlinked.length} 个不带任何关联列，也没有任何一列指向它们`
      + `（联动率 ${(coverage.ratio * 100).toFixed(0)}%）。417 个出厂包的联动率是 73.7%，`
      + '≥6 个实体且低于 25% 的只有 2/85 —— 这是离群，不是常态。'
      + '没有关系列时，详情页的反向子面板、关系下拉、以及 `rollup` 的 `via` 全都够不着：'
      + '几张表就是几本互不相干的台账，任何「档案页汇总」都汇不出来。'
      + (coverage.hub ? `目前被指向最多的是 ${coverage.hub}。` : ''),
    unlinked: coverage.unlinked.slice(0, 12),
    ...(coverage.unlinked.length > 12 ? { andMore: coverage.unlinked.length - 12 } : {}),
    ...(asked.length > 0 ? { asked } : {}),
    fix: '在每一张从属表上加一列指向中心表的关系：`{ "name": "elder", "label": "老人", "type": "relation", '
      + '"relationEntity": "Elder", "required": true }`。加上之后三样一起到位：这张表的列表页能按老人筛，'
      + '老人详情页自动长出这张表的反向子面板，中心表上还能写 `rollup`（`via` 就是这一列的名字）'
      + '把子行合计成一个数。已经 scaffold 过的产品用 `nocode extend <root> --stdin` 补，不必 redomain。',
    doNot: '不要为了连线去发明一张中心表：请求真的只是几本互不相干的台账时，这条是 report-only，不连就是对的。'
      + '也不要把「老人姓名」这种自由文本列改名当关系用 —— 它存的是名字不是引用，改掉会连同这一列的语义一起改掉。',
  };
}
