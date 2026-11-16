import { createHash } from 'node:crypto';

const COMPLETENESS_MODES = new Set(['auto', 'focused', 'industry-complete', 'user-defined']);
const CAPABILITY_SENTENCE = /(?:\b(?:supports?|shows?|displays?|provides?|allows?|manages?|includes?|requires?|uses?)\b|支持|展示|显示|提供|允许|管理|使用|包含|实现|能够|需要|要求|可以|必须|不得|只能|禁止|保留|默认|可)/iu;
const SURFACE_SUFFIX = /(?:总览|工作台|看板|日历|地图|中心|列表|详情|报表|配置|管理|目录|菜单|分析|前台|要求|容量|补货|异常|审计|台)$/u;
// Surface discovery uses verbs that normally introduce a new product surface.
// Policy verbs such as “must”, “may only”, and “must not” constrain the
// preceding surface; treating them as boundaries clips fields and relationships.
const CAPABILITY_ACTION = /展示|显示|支持|提供|管理|使用|允许|包含|实现|能够/gu;
const ATOMIC_ACTION = /^(?:新建|新增|创建|编辑|更新|删除|审批|审核|发布|驳回|确认|分配|导出|导入|提交|取消|退款|退票|改签|支付|排班|调度|派发|归档|恢复|启用|停用|上架|下架|上下架|绑定|解绑|核销|作废|撤销|重新出票|查看|查询|搜索|上传|下载|同步|结算|开票|流转|锁定|解锁|合并|拆分|盘点|补货|配置|设置|调整|排序|推荐|取消推荐)/u;

function splitActionEnumeration(value) {
  const source = String(value ?? '').trim();
  const match = source.match(/^(.*?(?:支持|允许|提供|可以|能够|要求|实现))(.+)$/u);
  if (!match) return [source];
  const actions = match[2]
    .split(/(?:[、,，]|(?:和|与|及)(?=[一-鿿]))/gu)
    .map(action => action.trim().replace(/[。；;]+$/gu, ''))
    .filter(Boolean);
  if (actions.length < 2 || !actions.every(action => ATOMIC_ACTION.test(action))) return [source];
  return actions.map(action => `${match[1]}${action}`);
}

export function stableSurfaceStarts(value) {
  const source = String(value ?? '');
  const segments = [...new Intl.Segmenter('zh', { granularity: 'word' }).segment(source)]
    .filter(segment => /[\p{Letter}\p{Number}]/u.test(segment.segment));
  const forcedStarts = [];
  for (const marker of source.matchAll(/(?:权限要求|数据要求)[：:]?/gu)) {
    forcedStarts.push(marker.index ?? 0);
  }
  for (const marker of source.matchAll(/(?:(?:顾客|用户|消费者|会员|客户)[一-鿿]{0,6}(?:前台|后台)[：:]|(?:后台与前台|前台与后台)(?=必须|需要|应当|应))/gu)) {
    forcedStarts.push(marker.index ?? 0);
  }
  const starts = [];
  for (const action of source.matchAll(CAPABILITY_ACTION)) {
    const actionIndex = action.index ?? 0;
    const nearby = segments.filter(segment => segment.index < actionIndex && actionIndex - segment.index <= 18);
    const suffixPosition = nearby.findLastIndex(segment => {
      if (!SURFACE_SUFFIX.test(segment.segment)) return false;
      const suffixEnd = segment.index + segment.segment.length;
      const bridge = source.slice(suffixEnd, actionIndex).trim();
      if (!bridge) return true;
      return /^(?:按|以|根据|通过|面向)/u.test(bridge);
    });
    if (suffixPosition < 0) continue;
    const suffix = nearby[suffixPosition].segment;
    const previous = nearby[suffixPosition - 1]?.segment ?? '';
    const precedingConjunction = nearby
      .slice(Math.max(0, suffixPosition - 4), suffixPosition)
      .findLastIndex(segment => /^(?:与|和)$/u.test(segment.segment));
    const conjunctionPosition = precedingConjunction < 0
      ? -1
      : Math.max(0, suffixPosition - 4) + precedingConjunction;
    const prefixCount = conjunctionPosition >= 1
      ? suffixPosition - conjunctionPosition + (nearby[conjunctionPosition - 1]?.segment.length === 1 ? 2 : 1)
      : suffix === '台'
      ? (previous.length === 1 ? 2 : 1)
      : (previous === '与' || previous === '和'
        ? (suffix === '异常' ? 3 : 2)
        : (previous.length === 1 || /^(?:总览|工作台|看板|日历|中心|列表|详情|报表|配置|管理|要求)$/u.test(suffix) ? 2 : 1));
    const startSegment = nearby[Math.max(0, suffixPosition - prefixCount)];
    let start = startSegment?.index;
    if (Number.isInteger(start) && source[start - 1] === '、') {
      const previousItem = segments.findLast(segment => segment.index < start - 1);
      if (previousItem && start - previousItem.index <= 8) start = previousItem.index;
    }
    if (Number.isInteger(start) && !starts.includes(start)) starts.push(start);
  }
  const inferredStarts = [...new Set(starts)]
    .filter(start => forcedStarts.every(forced => Math.abs(start - forced) > 8 && start < forced));
  return [...new Set([...forcedStarts, ...inferredStarts])]
    .sort((left, right) => left - right)
    .reduce((selected, start) => (
      selected.length === 0 || start - selected.at(-1) > 8
        ? [...selected, start]
        : selected
    ), []);
}

function splitRunOnSurfaces(value) {
  const source = String(value ?? '');
  const starts = stableSurfaceStarts(source);
  if (starts.length < 2) return [source];
  const prefix = source.slice(0, starts[0]).trim();
  const surfaces = starts.map((start, index) => source.slice(start, starts[index + 1] ?? source.length));
  if (prefix && CAPABILITY_SENTENCE.test(prefix)) surfaces[0] = `${prefix}${surfaces[0]}`;
  return [prefix && !CAPABILITY_SENTENCE.test(prefix) ? prefix : '', ...surfaces]
    .filter(Boolean);
}
export function scopeRequirementSource(source, audience) {
  if (audience !== 'toc' && audience !== 'tob') return String(source ?? '');
  const text = String(source ?? '');
  const marker = /(?:^|\n|[ \t]{2,})\s*(?:#{1,6}\s*)?(to\s*c|toc|c\s*端|消费者端|用户端|to\s*b|tob|b\s*端|运营端|管理端)\s*[：:]\s*/giu;
  const matches = [...text.matchAll(marker)];
  if (matches.length === 0) return text;
  const shared = text.slice(0, matches[0].index)
    .replace(/^\s*使用\s+\$?[a-z0-9-]+\s+做以下任务\s*$/gimu, '')
    .trim();
  const sections = [];
  for (const [index, match] of matches.entries()) {
    const label = String(match[1]).toLocaleLowerCase('en').replace(/\s+/gu, '');
    const target = /^(?:toc|c端|消费者端|用户端)$/u.test(label) ? 'toc' : 'tob';
    if (target !== audience) continue;
    const start = (match.index ?? 0) + match[0].length;
    const end = matches[index + 1]?.index ?? text.length;
    const section = text.slice(start, end).trim();
    if (section) sections.push(section);
  }
  return [shared, ...sections].filter(Boolean).join('\n');
}

export function capabilityClauses(value) {
  return String(value ?? '')
    .split(/(?:[；;]+|，(?=(?:(?:并|同时|且|以及)(?=展示|显示|支持|提供|管理|允许|包含|实现|能够|需要|要求|必须|不得|只能|禁止|保留|默认|可)|可以|可(?=展示|显示|支持|提供|管理|允许)|展示|支持|提供|管理|允许|包含|实现|能够|需要)))/gu)
    .flatMap(clause => clause.length >= 48
      ? splitRunOnSurfaces(clause)
      : [clause])
    .map(clause => clause.replace(/^(?:并|同时|且|以及)\s*/u, '').trim())
    .filter(clause => clause.length >= 4 && CAPABILITY_SENTENCE.test(clause))
    .flatMap(splitActionEnumeration);
}

function stableValue(value) {
  if (Array.isArray(value)) return value.map(stableValue);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value).sort().map(key => [key, stableValue(value[key])]),
  );
}

function sha256(value) {
  return createHash('sha256').update(JSON.stringify(stableValue(value))).digest('hex');
}

function baselineValue(baseline) {
  const { sha256: _digest, ...value } = baseline;
  return value;
}

function normalizedUserRequirement(requirement) {
  return {
    ...requirement,
    source: 'user',
    contractKeys: [...(requirement.contractKeys ?? [])],
  };
}

function industryRequirement(requirement) {
  return {
    id: `industry:${requirement.key}`,
    text: `Retain the selected industry capability ${requirement.label ?? requirement.key}.`,
    decision: 'accepted',
    contractKeys: [requirement.key],
    source: 'industry',
  };
}

// Short, ends in a colon: a heading for what follows. The bound keeps a real sentence
// that happens to end in a colon -- a rule, a definition -- out of the filter.
const LIST_HEADER = /^.{0,24}[:：]$/u;

// A line of the evaluation-access contract, not a line of the product's PRD.
//
// Every request ends with a delivery protocol — the login entry, the account, the expected
// landing route, what the demo data may contain. Most requests write it as a table or under
// a heading that carries「非业务需求」, and it never reached this function. Two of the 101
// corpus requests write it as a plain bullet list instead:
//
//     - access_mode: authenticated
//     - login_entry: /login
//     - demo_data: 仅包含用于验收的 mock 行政数据：…合同审批与版本记录
//
// and each of those bullets became a graded product requirement. The last one is the
// expensive one: `requirementKind` reads 「审批」/「记录」 in it and returns
// `action-workflow`, so `REQUIREMENT_INTERACTION_GAP` **blocks scaffold** until the payload
// declares an action for a sentence describing the evaluator's fixtures. The two ways out
// were both wrong — invent a dead `actions` entry, or edit the frozen request.
//
// The vocabulary is closed and ascii, which is what keeps this from eating real bullets:
// measured over the PRD half of all 101 requests, 14 of 4,438 bullets match, all 14 in the
// two protocol blocks, and no Chinese-keyed bullet (「角色：…」「入口：…」) matches at all.
const PROTOCOL_KEY = new RegExp(
  '^(?:\\*\\*)?\\s*(?:access_mode|login_entry|login_url|login_identifier|login_id'
  + '|username|account|password|passcode|role|expected_landing|demo_data|evaluation_entry'
  + '|eval_entry|credential|credentials)\\s*(?:\\*\\*)?\\s*[:：]', 'iu');

// 一句自称「不是需求」的话,不是需求。
//
// 这批 PRD 的写法里有一族固定句式,用来说明某个维度**原始诉求没有约束**,交给 Builder 自己
// 定,并且明说「不作为需求验收项」:
//
//   用户角色：本维度未由用户明确约束，由 Builder 在不改变已确认目标、角色、对象、流程和
//   规则的前提下自主设计；不作为需求验收项。
//
// 抽取器把它当成一条 explicit 需求收下,于是下游每一道门都要为它找证据:`requirement-coverage`
// 要 `view:*` 加一个域键,`semantic-proof` 判它 `needs-ai`(实测原话:「authorization
// declaration lacks allow/deny projection evidence」),而 `judge --business` 只要有
// needs-ai 就是 blocker。也就是说,一句写着「这条不验收」的话,能把整份业务分判成不合格。
//
// 语料标定(temp/justice 的 101 份请求,只看题面那一段):**70** 份带这族句式,共 **143** 个
// 从句。逐条读过之后,只有 **2** 个从句在免责语之外还带着真需求 ——
//   「页面布局和视觉设计未由用户明确约束,**但**用户指定应用颜色为黑色和橙色…」
//   「权限：教师、名单准备人员…分别执行创建/激活…；更细权限未由用户约束,不作扩展」
// 所以这里删的是**免责语本身**,不是整个从句:把免责短语连同它固定的续写(由 Builder…自主
// 设计 / 不作扩展 / 不作为需求验收项)剪掉,剩下的照旧当需求。上面那两条因此原样留下,
// 而 141 条剪完什么也不剩的直接不入册。
//
// 只吃到逗号为止(`[^，,；;]*`),这一条是关键:免责语后面跟着 `，但…` 的那句,贪一点就会把
// 真需求一起吃掉。
const DISCLAIMER = new RegExp(
  '[^，,；;]*?(?:未由用户(?:明确)?约束|不作为需求验收项|不作为验收项)[^，,；;]*'
  + '(?:[，,；;]\\s*(?:由\\s*)?Builder[^，,；;]*)*'
  + '(?:[，,；;]\\s*(?:不作为需求验收项|不作为验收项|不作扩展)[^，,；;]*)*',
  'gu',
);

// 剪掉免责语之后还剩什么。只剩标点、项目符号,或者只剩一个「权限：」这样的光杆标题时,
// 这一整条就不是需求 —— 与上面 `LIST_HEADER` 判空标题是同一条理由。
export function withoutDisclaimer(text) {
  const rest = String(text ?? '')
    .replace(DISCLAIMER, '')
    .replace(/^[\s:：·、,，;；*#>-]+|[\s:：·、,，;；*#>-]+$/gu, '')
    .replace(/\*\*/gu, '')
    .trim();
  if (!rest) return '';
  return LIST_HEADER.test(rest) ? '' : rest;
}

// 一份 PRD 常常自己划出「这一期不建」的那几节:「### 1.5 一期不做或不自动化」「### 4.2 后续阶段」
// 「## 17.2 二期」。它们和免责语是同一件事 —— 作者已经决定不验收 —— 而在这之前判据把它们当
// explicit PRD leaf,于是 scaffold 要求「任意格式 Excel 和复杂 PDF/OCR 自动识别」给出领域映射,
// 而正确的产品恰恰不该有那个面。剪的是整节:从这个标题到下一个同级或更高级标题。
// 98 份语料标定:只有 1 份 PRD 划出了这样的章节,剪掉它自己的 41 条叶子(0.7%),其余 97 份零变化。
const DEFERRED_CLAUSE = /^(?:后续|二期|三期|未来|以后|下一阶段)\s*(?:再|可|将|另行|考虑)/u;
const OBLIGATION = /(?:必须|不得|不可|只能|应当|需要|禁止|严格)/u;
// 一份长 PRD 常带几节讲**这份文档自己**:编写目的、来源追踪矩阵、完整性检查记录、
// 「Markdown 表格：列数一致，未发现断裂表格」。它们描述文件,不描述产品 —— 没有任何实体、
// 字段或动作能兑现「围栏成对闭合」,而 explicit leaf 欠一个领域键,于是 scaffold 永远拒绝。
const DOCUMENT_META_HEADING = /(?:文档说明|编写目的|信息状态标记|整合原则|源文件与可追溯性|来源追踪|完整性检查|一致性检查|机械一致性|剩余不确定性|文档可用性|变更记录|修订历史|check\s*\d+[：:]|document\s+(?:history|conventions))/iu;
const DEFERRED_HEADING = /(?:一期不做|不做或不自动化|后续阶段|后续批次|当前批次不关注|未来阶段|下一阶段|二期|三期|后续规划|out\s+of\s+scope|non-?goals?|future\s+(?:phase|work|scope))/iu;
export function withoutDeferredSections(source) {
  const lines = String(source ?? '').split(/\r?\n/gu);
  const kept = [];
  let skipDepth = 0;
  for (const line of lines) {
    const heading = /^(#{1,6})\s+(.*)$/u.exec(line);
    if (heading) {
      const depth = heading[1].length;
      if (skipDepth && depth <= skipDepth) skipDepth = 0;
      if (!skipDepth && (DEFERRED_HEADING.test(heading[2]) || DOCUMENT_META_HEADING.test(heading[2]))) { skipDepth = depth; continue; }
    }
    if (!skipDepth) kept.push(line);
  }
  return kept.join('\n');
}

export function extractExplicitRequirements(source) {
  const sourceText = withoutDeferredSections(source);
  const requirements = [];
  const seen = new Set();
  const seenText = new Set();
  // Memoised because the caller below is quadratic and this is not.
  //
  // `nearDuplicate` is reached from `requirements.some(r => nearDuplicate(r.text, text))`,
  // so every candidate is compared against every requirement accepted so far, and each
  // comparison used to rebuild *both* trigram sets from scratch. The right-hand side is
  // the same string for a whole `.some()` sweep, and the left-hand sides are the same
  // strings again on the next call.
  //
  // Measured on a real 59-module PRD (1,249 requirement candidates), by CPU profile of
  // `forge scaffold`: `shingles` was 11.4s of a 57.9s run — the largest non-idle cost in
  // the whole scaffold, an order of magnitude above anything else in it. The set for a
  // given string is a pure function of that string, so the work was all repeat: ~1.5M
  // constructions for ~1.2K distinct strings.
  //
  // The cache is function-scoped, so it lives exactly as long as one extraction and does
  // not leak across runs; the `< 40` guard in `nearDuplicate` still runs first, so short
  // strings never enter it.
  const shingleCache = new Map();
  const shingles = value => {
    const key = String(value);
    const memoised = shingleCache.get(key);
    if (memoised !== undefined) return memoised;
    const compact = key.replace(/[\s，。；;：:、]/gu, '');
    const set = new Set(Array.from({ length: Math.max(0, compact.length - 2) }, (_unused, index) => compact.slice(index, index + 3)));
    shingleCache.set(key, set);
    return set;
  };
  const nearDuplicate = (left, right) => {
    if (left.length < 40 || right.length < 40) return false;
    const a = shingles(left);
    const b = shingles(right);
    if (a.size === 0 || b.size === 0) return false;
    let shared = 0;
    for (const item of a) if (b.has(item)) shared += 1;
    return shared / Math.min(a.size, b.size) >= 0.65;
  };
  const add = (id, text) => {
    const normalizedId = id?.toLowerCase();
    const normalizedText = text
      ?.trim()
      .replace(/^[\s:：·-]+|[。！？!?；;]+$/gu, '')
      .replace(/\s+/gu, ' ');
    if (
      !normalizedId
      || !normalizedText
      || seen.has(normalizedId)
      || seenText.has(normalizedText)
      || requirements.some(requirement => requirement.text.includes(normalizedText))
      || (
        normalizedId.startsWith('prompt-')
        && requirements.some(requirement => nearDuplicate(requirement.text, normalizedText))
      )
    ) return;
    // A clause that ends in a colon introduces the list under it, and the items in
    // that list are extracted as their own leaves. `至少包含这些页面：` is not a
    // requirement -- there is nothing in it to build -- but it was accepted as one,
    // and an explicit leaf owes a `view:*` and a domain key. A recorded run got
    // `REQUIREMENT_DOMAIN_GAP` for exactly that fragment and closed it by bolting an
    // `entity` onto a Dashboard the payload had deliberately declared without one, so
    // the contract absorbed a change that answered a colon.
    if (normalizedId.startsWith('prompt-') && LIST_HEADER.test(normalizedText)) return;
    if (normalizedId.startsWith('prompt-') && PROTOCOL_KEY.test(normalizedText)) return;
    // 免责语只剪 prompt 抽出来的叶子。`module-*` 是来源契约自己编号的条目,那是有人决定
    // 要验收的东西,不该被一句话里的措辞改掉。
    if (normalizedId.startsWith('prompt-') && withoutDisclaimer(normalizedText) === '') return;
    // 「后续可增加英文」是作者记下的一句延后,不是这一期要建的东西 —— 和整节「后续阶段」
    // 一样,只是写成了一句。分界不在「后续」这个词上:「后续领取、归还…必须按合法状态顺序处理」
    // 和「后续业务只复用已发布版本」都是真需求,它们带着义务动词。判据取「后续/二期/未来 +
    // 可/将/另行/考虑/再」且整句没有义务动词。98 份语料 5935 条叶子里命中 2 条,都是延后声明。
    if (normalizedId.startsWith('prompt-') && DEFERRED_CLAUSE.test(normalizedText) && !OBLIGATION.test(normalizedText)) return;
    seen.add(normalizedId);
    seenText.add(normalizedText);
    requirements.push({ id: normalizedId, text: normalizedText });
  };
  const pattern = /\b(module-[a-z0-9-]+)\s*[·:：]\s*([^\n\r]{1,160})/giu;
  for (const match of sourceText.matchAll(pattern)) {
    add(match[1], match[2]);
  }
  const tableHeaderPattern = /^(?:功能模块|功能说明|模块|功能|需求|说明|capability|feature|module|description)$/iu;
  // A table's header row is column labels, not a requirement. Markdown says which row that
  // is — the one the delimiter row (`|---|---|`) follows — and that test needs no vocabulary,
  // which is what the name list above could only approximate: 「术语 | 定义」, 「导航域 | 核心页面」
  // and 「层级 | 建议 | 要点」 all became explicit PRD leaves, and an explicit leaf owes a domain
  // key its own column headings can never carry. A recorded run closed two of them by inventing
  // entities named after the headings, which is the failure this file already warns about one
  // check further down.
  const lines = sourceText.split(/\r?\n/gu);
  const delimiterRow = /^\s*\|(?:\s*:?-{3,}:?\s*\|)+\s*$/u;
  for (const [index, line] of lines.entries()) {
    if (!/^\s*\|.*\|\s*$/u.test(line)) continue;
    if (delimiterRow.test(lines[index + 1] ?? '')) continue;
    const cells = line
      .trim()
      .slice(1, -1)
      .split('|')
      .map(cell => cell.trim())
      .filter(Boolean);
    if (
      cells.length === 0
      || cells.every(cell => /^:?-{3,}:?$/u.test(cell))
      || cells.every(cell => tableHeaderPattern.test(cell))
    ) continue;
    const moduleId = cells.find(cell => /^module-[a-z0-9-]+$/iu.test(cell));
    const text = cells.filter(cell => cell !== moduleId).join('：');
    if (!text) continue;
    add(
      moduleId ?? `prompt-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`,
      text,
    );
  }
  const bulletPattern = /^[ \t]*(?:[-*+•]|\d+[.)、])[ \t]+(.{4,500})$/gmu;
  for (const match of sourceText.matchAll(bulletPattern)) {
    const item = match[1]?.trim();
    if (!item || /^module-[a-z0-9-]+\s*[·:：]/iu.test(item)) continue;
    const clauses = item
      .split(/[。！？!?]+/gu)
      .flatMap(capabilityClauses);
    for (const clause of clauses.length > 0 ? clauses : [item]) {
      add(`prompt-${createHash('sha256').update(clause).digest('hex').slice(0, 12)}`, clause);
    }
  }
  const proseSentences = sourceText
    .replace(/^[ \t]*(?:[-*+•]|\d+[.)、])[ \t]+.*$/gmu, '')
    .replace(/^\s*\|.*\|\s*$/gmu, '')
    .split(/(?:[。！？!?]+|\.(?=\s|$))/gu);
  for (const sentence of proseSentences) {
    if (/^\s*(?:visual|design)\s+signature\s*:/iu.test(sentence)) continue;
    if (/\bmodule-[a-z0-9-]+\b/iu.test(sentence)) continue;
    for (const clause of capabilityClauses(sentence)) {
      add(`prompt-${createHash('sha256').update(clause).digest('hex').slice(0, 12)}`, clause);
    }
  }
  return requirements;
}

export function missingSourceRequirementIds(sourceRequirements, requirements) {
  const selected = new Set((requirements ?? []).map(requirement => requirement?.id));
  return (sourceRequirements ?? [])
    .map(requirement => requirement.id)
    .filter(id => !selected.has(id));
}

function assertSourceRequirementsAccepted(sourceRequirements, requirements) {
  const requirementsById = new Map(
    (requirements ?? []).map(requirement => [requirement?.id, requirement]),
  );
  for (const sourceRequirement of sourceRequirements ?? []) {
    const requirement = requirementsById.get(sourceRequirement.id);
    if (requirement?.decision !== 'accepted') {
      throw new Error(
        `REQUIREMENT_SOURCE_NOT_ACCEPTED: explicit PRD leaf ${sourceRequirement.id} must be accepted`,
      );
    }
  }
}

function assertDistinctSourceMappings(sourceRequirements, requirements) {
  const sourceIds = new Set(sourceRequirements.map(requirement => requirement.id));
  const mappedIds = new Map();
  const domainMappedIds = new Map();
  for (const requirement of requirements) {
    if (!sourceIds.has(requirement.id) || requirement.decision !== 'accepted') continue;
    const contractKeys = [...new Set(requirement.contractKeys ?? [])].sort();
    const mapping = contractKeys.join('\n');
    if (!mapping) continue;
    const previousId = mappedIds.get(mapping);
    if (previousId) {
      throw new Error(
        `REQUIREMENT_SOURCE_COLLAPSE: ${previousId} and ${requirement.id} use the same implementation mapping`,
      );
    }
    mappedIds.set(mapping, requirement.id);

    const domainMapping = contractKeys.filter(key => !key.startsWith('view:')).join('\n');
    if (!domainMapping) continue;
    const previousDomainId = domainMappedIds.get(domainMapping);
    if (previousDomainId) {
      throw new Error(
        `REQUIREMENT_DOMAIN_COLLAPSE: ${previousDomainId} and ${requirement.id} use different views but the same domain implementation mapping`,
      );
    }
    domainMappedIds.set(domainMapping, requirement.id);
  }
}

export function createRequirementBaseline({
  requirements = [],
  implementationCoverage,
  mode = 'auto',
  sourceRequirements = [],
}) {
  if (!COMPLETENESS_MODES.has(mode)) {
    throw new Error(`REQUIREMENT_BASELINE_INVALID: unsupported completeness mode ${mode}`);
  }
  const missingSourceIds = missingSourceRequirementIds(sourceRequirements, requirements);
  if (missingSourceIds.length > 0) {
    throw new Error(
      `REQUIREMENT_SOURCE_GAP: missing explicit requirements ${missingSourceIds.join(', ')}`,
    );
  }
  assertSourceRequirementsAccepted(sourceRequirements, requirements);
  assertDistinctSourceMappings(sourceRequirements, requirements);
  const userRequirements = requirements.map(normalizedUserRequirement);
  const acceptedCount = userRequirements.filter(item => item.decision === 'accepted').length;
  const resolvedMode = mode === 'auto'
    ? acceptedCount <= 3 ? 'industry-complete' : 'user-defined'
    : mode === 'focused' ? 'user-defined' : mode;
  const coveredKeys = new Set(userRequirements.flatMap(item => item.contractKeys));
  const inferred = resolvedMode === 'industry-complete'
    ? (implementationCoverage?.requirements ?? [])
      .filter(requirement => !coveredKeys.has(requirement.key))
      .map(industryRequirement)
    : [];
  const value = {
    schemaVersion: 1,
    mode: resolvedMode,
    sourceRequirementIds: sourceRequirements.map(requirement => requirement.id),
    requirements: [...userRequirements, ...inferred],
  };
  return { ...value, sha256: sha256(value) };
}

export function validateRequirementBaseline({ baseline, coverage }) {
  if (baseline?.schemaVersion !== 1 || !Array.isArray(baseline.requirements)) {
    throw new Error('REQUIREMENT_BASELINE_INVALID: schemaVersion 1 is required');
  }
  const expectedDigest = sha256(baselineValue(baseline));
  if (baseline.sha256 !== expectedDigest) {
    throw new Error('REQUIREMENT_BASELINE_INVALID: baseline digest is stale');
  }
  if (coverage?.baselineSha256 !== expectedDigest) {
    throw new Error('REQUIREMENT_BASELINE_INVALID: coverage baseline digest is stale');
  }
  const coveredById = new Map((coverage.requirements ?? []).map(item => [item.id, item]));
  for (const requirement of baseline.requirements) {
    const covered = coveredById.get(requirement.id);
    if (!covered) {
      throw new Error(`REQUIREMENT_BASELINE_GAP: missing ${requirement.id}`);
    }
    const expected = stableValue({
      id: requirement.id,
      text: requirement.text,
      ...(requirement.kind ? { kind: requirement.kind } : {}),
      decision: requirement.decision,
      contractKeys: requirement.contractKeys ?? [],
      source: requirement.source,
      ...(requirement.reason ? { reason: requirement.reason } : {}),
    });
    const actual = stableValue({
      id: covered.id,
      text: covered.text,
      ...(covered.kind ? { kind: covered.kind } : {}),
      decision: covered.decision,
      contractKeys: covered.contractKeys ?? [],
      source: covered.source,
      ...(covered.reason ? { reason: covered.reason } : {}),
    });
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`REQUIREMENT_BASELINE_GAP: changed ${requirement.id}`);
    }
  }
  return {
    mode: baseline.mode,
    total: baseline.requirements.length,
    user: baseline.requirements.filter(item => item.source === 'user').length,
    industry: baseline.requirements.filter(item => item.source === 'industry').length,
  };
}
