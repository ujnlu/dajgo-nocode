// 请求要的是一条漏斗,而这个渲染器画不出漏斗。
//
// nocode 的形态库(`archetype-map.mjs` + `template-fragment/structures/`)有 16 种:
// List / Detail / Form / Board / Calendar / Chart / Dashboard / Gallery / Map / Timeline /
// Attachments / Inbox / TOC / catalog / period-report / trash。**全部是「一个记录集合的
// 不同呈现」,没有一个是「流程」**;`derive` 又给每个实体一个 `EntityList`。于是一条八步
// 预订漏斗和一张后台台账经过同一条管线会得到同一种东西。
//
// 实测:一份点名要 `搜索→结果→房型→航班→附加→客户→支付→确认` 的旅游预订 PRD,
// 交付出去是一张扁平的 `BookingOrder` CRUD 表单,该维度 D1=0.172、总分 0.81/10。
// 每一道门都是绿的 —— 因为没有任何一道门问过「请求要的是不是一条流程」。
//
// 这道门不修复漏斗,它只是不再假装。一个诚实的「这条画不出来」比一张冒充它的表单
// 得分高,也比让下一轮继续在错误的形态上做微调便宜。
//
// 标定(20 份 PRD 盲测段):命中 1/20,真阳性 1/1。命中少是对的 —— 箭头链在这批语料里
// 大多连的是**状态**(`待处理→进行中→已交付`)、工序(`切割→弯曲→组装`),甚至模型回退链
// (`Gemini→Anthropic→OpenAI`)。那些用「实体 + 状态机 + CRUD」表达本来就是对的,
// 把它们一起拦下来会删掉整类正确的产品(`audience-cue-hard-filter`)。
// 「招聘漏斗报表」「转化漏斗图」里的漏斗是一张**图**,不是一条要人依次走过的旅程 —— 它由
// 一个 Chart 视图画出来,这个渲染器画得出。实测一份 HR PRD:全篇只有「招聘漏斗报表可打开」
// 一处「漏斗」,这道门据此拦下整份 payload(`NOCODE_STRUCTURAL_VIEW_GAP`),作者付了两轮
// payload-lint 才过。名词后面跟着报表/图/分析/统计的,不算点名了一条旅程。
const FUNNEL_WORD = /结算流程|下单流程|预订流程|报名流程|投保流程|开户流程|购物车结算|checkout|(?:漏斗|funnel)(?!\s*(?:报表|图表?|分析|统计|视图|看板|数据|页|chart|report|view|analytics|dashboard))/i;
const ACTION = /选择|填写|输入|上传|确认|支付|提交|搜索|挑选|勾选|下单|预订|结算|付款|search|select|fill|confirm|pay|submit|checkout/i;
// 状态词的形状:全大写枚举、下划线拼写、或「已/待/未」开头的完成态。
const STATEISH = /^[A-Z][A-Z_]{2,}$|^[a-z]+_[a-z_]+$|^(已|待|未)/;
// 链尾常常带一整句解释,只按每段的头若干字判形。
const HEAD = 12;
const MIN_ACTION_STEPS = 3;

/** 请求里有没有一条「人要依次走过的动作」的链。 */
export function funnelJourney(request) {
  const text = String(request || '');
  const named = FUNNEL_WORD.test(text);
  let longest = null;
  for (const line of text.split('\n')) {
    const parts = line.split(/\s*(?:→|->|=>)\s*/).map(part => part.trim()).filter(Boolean);
    if (parts.length < 3) continue;
    const heads = parts.map(part => part.slice(0, HEAD));
    // 一半以上是状态词 → 这是状态机,不是漏斗。
    if (heads.filter(head => STATEISH.test(head)).length >= heads.length / 2) continue;
    if (heads.filter(head => ACTION.test(head)).length < MIN_ACTION_STEPS) continue;
    if (!longest || heads.length > longest.length) longest = heads;
  }
  return { funnel: Boolean(longest) || named, named, steps: longest ?? [] };
}

export const FUNNEL_GAP_CODE = 'NOCODE_STRUCTURAL_VIEW_GAP';
export const FUNNEL_ESCAPE_FLAG = '--allow-flattened-journey';

/**
 * @param {string} request `forge/user-prompt.md` 的原文。
 * @param {(view: unknown) => string|null} viewShape `journey-coverage.mjs` 的那一个,
 *   传进来而不是在这里再写一份 —— 形态表是在 417 个出厂包上量出来的,只该有一份。
 */
export function funnelGapFinding(request, payload, viewShape, { allowFlattenedJourney = false } = {}) {
  const journey = funnelJourney(request);
  if (!journey.funnel || allowFlattenedJourney) return null;
  const views = Array.isArray(payload?.views) ? payload.views : [];
  // 「扁平」的定义:每一个视图都只是某个记录集合的一种呈现。这个渲染器今天只会画这些,
  // 所以这个判断在今天恒为真;它写在这里是为了在漏斗形态被建出来的那天自动让路。
  // `viewShape` 对未知 `type` 返回 null,而 null 正是「不是这 16 种记录呈现之一」——
  // 那是这道门要让路的情形,不是要忽略的噪声。把它 filter 掉会让「漏斗形态被建出来」
  // 这件事对这道门不可见,门就永远退不了场。
  const shapes = views.map(view => viewShape(view));
  const RECORD_SURFACES = ['list', 'detail', 'form', 'dashboard', 'board', 'calendar'];
  const flat = shapes.every(shape => shape !== null && RECORD_SURFACES.includes(shape));
  if (!flat) return null;
  return {
    severity: 'block',
    code: FUNNEL_GAP_CODE,
    detail: `请求描述的是一条有序的多步旅程${journey.steps.length ? `(${journey.steps.join(' → ')})` : ''}`
      + `,而这份 payload 的 ${views.length} 个视图全是记录集合的呈现`
      + `(${[...new Set(shapes)].join('/') || '无'})。`,
    why: '这个渲染器的形态库里没有漏斗:16 种 archetype 全是「一个记录集合的不同呈现」,'
      + '`derive` 又给每个实体一个 `EntityList`。一条八步预订旅程和一张后台台账经过同一条'
      + '管线会得到同一种东西。一次实测里,一份点名要「搜索→结果→房型→航班→附加→客户→'
      + '支付→确认」的预订产品交付成了一张扁平的 CRUD 表单,该维度 0.172、总分 0.81/10,'
      + '而每一道门都是绿的 —— 因为没有任何一道门问过「请求要的是不是一条流程」。',
    fix: '这条旅程不该由 nocode 冒充。三条出路,按诚实程度排序:'
      + '(1) 把这个产品的消费端转给 dajgo-forge 做页面 authoring + browser QA,'
      + 'nocode 只保留后台管理面与可确定的后端 contract;'
      + '(2) 与需求方确认这条旅程降级为「一张表单 + 状态机」是可接受的,'
      + `然后用 \`${FUNNEL_ESCAPE_FLAG}\` 重跑,把降级记成一个**决定**而不是一次疏忽;`
      + '(3) 在交付说明里明确写下这条旅程未实现。'
      + '不要为了过这道门去改视图的 `type` —— 那只是把「画不出来」换成「看起来画出来了」。',
    ...(journey.steps.length ? { requestedSteps: journey.steps } : {}),
  };
}
