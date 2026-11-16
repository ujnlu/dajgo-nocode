// A page the request asked for by name, and whether the product ships one.
//
// 「大部分页面只是通用增删改查列表，缺少真正的：教练仪表盘与新内容提醒、客户详情工作台、
// 按天交互式训练计划…」 — an acceptance review of a delivered fitness console. The product
// had 13 views and every one of them was an `EntityList`, while `requirement-coverage.json`
// marked all 90 requirements `accepted`, including these four:
//
//   「**教练仪表板**：支持搜索、筛选、创建、编辑和激活/停用客户」        -> view:client-list
//   「教练仪表板显示客户上传的新内容提示器」                              -> view:client-list
//   「**教练审核与监控**：教练通过仪表板查看客户上传的新内容…」          -> view:client-list
//   「SUPER…：教练管理仪表盘：活跃和不活跃客户、练习库、食物库…」        -> view:admin-list
//
// Each one bound to *a* view, so coverage was satisfied and green, and the surface the
// sentence names was a table of clients. That is what makes this checkable without any
// inference: the requirement text names the kind out loud. Nothing here guesses what an
// entity "wants" to be — a rule of that shape was measured against the 416 packs' own
// authored view types and every version of it failed (a state field predicts `Board` at 13%
// precision, an image field predicts `Gallery` at 0%), which is the same answer
// `entityPresentation` got and the reason it is authored rather than derived.
//
// Calibrated over the 13 scaffolded roots on disk:
//
//   fitness console      4 named, 4 unfulfilled   product ships only List   <- the review
//   宴请酒店 PRD          16 named, 3 unfulfilled  Board + Dashboard + List  <- 13 honoured
//   the other 11 roots   0 named                  silent
//
// The PRD row is why partial delivery is reported rather than failed: that product does
// build dashboards and kanbans, and the three it misses are `/catering` and `/feast`, two
// by-date scheduling workbenches that came out as lists. Naming them is useful; refusing the
// product over them is not. A product that ships *none* of the kinds it was asked for is the
// other case, and that is the one the review scored.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { canonicalKindFor } from './archetype-map.mjs';

// The words a request uses for a surface, and the canonical kind each names. Only kinds this
// renderer can actually draw are listed — asking for a page nobody can build is a different
// finding, and `capability-coverage` is where it belongs.
// 「数据看板」是仪表盘，不是泳道看板，而这道门说的是反话。
//
// 「数据看板：老人实时监测一览」要 Board，绑定的视图是 Dashboard —— 一份智慧养老 PRD 上这句话
// 印了三遍，而它的两个 Dashboard 本来就是对的。那次运行只能按门给的唯一出路作答：把两个
// Dashboard 全改成 KanbanBoard，交付出去的产品首页于是变成六列「入住流程」看板，验收评审把它
// 记成 P1「首页回答了错误的业务问题」。一道只能靠把产品改坏来满足的门，是门唯一不该有的形状，
// 而这里的成因只是一条正则里的一个分支。
//
// 语料标定（416 个包自己的标签）：看板 1,946 处，其中 23 处在「数据看板」里、3 处在「大屏」里
// ——这 26 处全是仪表盘（智慧数据看板、采购金额指标大屏、政务数字大屏），其余 1,920 处是真的
// 泳道看板（项目复盘看板、配送订单看板、用药轮次看板）。所以豁免按连续片段给，不按词给：
// 「数据看板」读作 Dashboard，光杆「看板」仍读作 Board，两者同时出现的句子两条都点亮。
export const SURFACE_WORDS = [
  [/仪表盘|仪表板|驾驶舱|概览页|总览页|数据看板|数据大屏|数据面板|大屏|\bdashboard\b/iu, 'Dashboard'],
  [/(?<!数据)看板|泳道|拖拽卡片|\bkanban\b/iu, 'Board'],
  [/日历视图|日历页|排期视图|档期视图|\bcalendar view\b/iu, 'Calendar'],
  // 柱状图 / 饼图 / 折线图 / gráfico 也是点名了一张图表。`derive-precheck` 自己那条图表正则
  // 一直认这几个词，而这张表不认 —— 两套词表并存，早说的那句和晚拦的这道就会对不上。合并到
  // 这里，因为门读的是这一份。
  // 标定（两份语料，加宽的净代价）：101 份 PRD 里「只含扩展词、不含原有词」的 **0** 份，
  // 46 条请求语料 **0** 条 —— 也就是说这一次加宽在现有语料上一次都没有多拦，它只在一份
  // 通篇只说「柱状图」的请求上才第一次开口。
  [/图表|走势图|趋势图|统计图表|柱状图|饼图|折线图|条形图|环形图|\bchart\b|gr[aá]ficos?\b/iu, 'Chart'],
  [/画廊|图墙|相册页|\bgallery\b/iu, 'Gallery'],
  [/时间线|时间轴|\btimeline\b/iu, 'Timeline'],
  // 一条记录自己那一页。这一行迟到的原因写在 `prd-pages.mjs` 的 `QUALIFIED_PAGE` 上面,而那
  // 段注释是错的:它说「this renderer has no single-record kind to give」,理由是
  // `RAW_TYPE` 里没有 `Detail`。渲染器一直有 —— `CANONICAL_KINDS` 第三个就是 `Detail`,
  // `supportsKind` 对它无条件返回 true,`render-app.mjs` 见到 Detail 就同时发
  // `/<path>` 与 `/<path>/:record` 两条路由。断的只是这张词表和 `RAW_TYPE`,同一个形状第
  // 三次:R16 的 `compileField` 白名单逐键抄却漏了 `lookupField`(commit 02eeffa8),那一列
  // 于是永久显 `—`;这一次漏的是「详情」这个词,代价是**按外部键寻址的详情页一条都长不出来**。
  //
  // 语料标定(417 个包自己的 `view.type` 当答案键,`canonicalKindFor` 归一之后比):标题里
  // 写着 详情/详细页/detail 的视图 **111** 个,归一后是 `Detail` 的 **111** 个,
  // 假阳性 **0**,精确率 **100.00%**。15 个「看起来假」的全部是 `DetailView` 这个拼法,
  // 而 `TYPE_MAP` 把它也归到 `Detail`,所以它们是真阳性。召回 31.5%(352 个 Detail 视图里
  // 111 个标题这么说)—— 召回低是对的,这条只认作者写出来的那些,不猜剩下的。
  //
  // 放在 Board 后面、Timeline 后面:`surfaceKindsNamed` 取第一个命中,而「订单详情看板」这
  // 种句子作者要的是看板。详情是最弱的那个限定词,所以它排最后。
  [/详情|详细页|\bdetail\b/iu, 'Detail'],
];

// `Detail` is read from a page's *title* only, never from the sentence around it.
//
// 量过才分的家:5 份 PRD 里,标题自己说「详情」→ 归一后是 Detail 的 111/111(417 个包当答案
// 键),精确率 100%;而「标题没说、周围那句说了」的 Detail 命中 2 个,**两个都是假的** ——
// frappe-complex-03 L23 的 `销售管理`(整句是 §5 的模块清单,里面顺带列了「销售详情」这个操作)
// 和 light-web L26 的 `蜡烛与鲜花`。模块清单里出现「详情」这个操作名,不等于**这个模块页自己**
// 是详情页。语句回退对 Dashboard / Board 是对的(「这一页要有个看板」),对 Detail 是 0/2。
//
// 同时这也是 `verify` 的 `surface-kind` 门读的同一张表。要求句里写了「详情」就判定产品必须交
// 一个 Detail 页 —— 那是给这道门凭空加一条全新的失败,而不是把已有的能力接通。所以默认词表
// (门读的那份)不含 Detail,只有显式要求单记录词汇的调用方拿得到它。
const SINGLE_RECORD_KINDS = new Set(['Detail']);

// 一条路径不是一种页面形态。
//
// 评测交付协议那张表的「预期落点」写的是 `/dashboard` —— 一个**地址**,评审打开它就行,
// 至于那个地址上摆的是列表还是汇总卡片,协议一个字都没说,而且它自己在标题里写着
// 「非业务需求」。这张词表却按 `\bdashboard\b` 在整段文本上匹配,于是把这行地址读成了
// 「这个产品必须有一张 Dashboard 形态的页面」。
//
// 这和本文件顶上已经记过的那次是同一个形状:kind 词命中在机器生成的 view id
// (`airport-ground-handling--enterprise--process-timeline`)里。那次命中在标识符里,
// 这次命中在 URL 里,两次都不是有人用这个词描述了一张页面。
//
// 语料标定(temp/justice 的 101 份请求原文,只看盲测题面那一段):Dashboard 词表命中
// **94** 份,其中 **59** 份把 URL 路径去掉之后就不再命中了 —— 也就是说这 59 份里
// 「dashboard」只作为 `/dashboard` 这个地址出现过。剩下 35 份仍然命中(它们真的写了
// 仪表盘 / 概览页 / dashboard 这个词),7 份从头到尾没提。所以去掉路径既不会让真正点名
// 的那 35 份失声,又能让 59 份不再因为一个地址被要求补一张没人要的汇总页。
//
// 代价不是「门变松」,是门不再逼着产品长出多余的页:`verify` 的 surface-kind 是**阻断**级,
// 而它给的唯一出路是 `extend` 一个 Dashboard 视图。一个 §7 明说首页就是产品列表的产品,
// 为了过这道门去加一张汇总页,正是本文件上面记过的「把两个 Dashboard 全改成 KanbanBoard,
// 交付出去的首页变成六列看板」那种改法的镜像。
//
// 只吃看得出是地址的那些:`/` 后面紧跟 ASCII 字母数字,可以再跟若干 `/段` 或 `:参数`,
// 允许前后包着反引号,以及整条 `http(s)://…`。中文里的「开启/关闭」不会被吃掉 —— `/` 后面
// 是中文,不匹配。
// `\b` 在这里是错的:反引号和 `/` 都是非单词字符,两者之间根本没有单词边界,加上它
// 这条正则对 `` `/dashboard` `` 一次都不命中 —— 而带反引号正是这张表的写法。
const ROUTE_TOKEN = /`?(?:https?:\/\/[^\s`)\]]+|(?:\/[A-Za-z0-9_\-.:]+)+\/?)`?/gu;

export function withoutRoutePaths(text) {
  return String(text ?? '').replace(ROUTE_TOKEN, ' ');
}

// 「科目表」不是一张图表。
//
// `chart of accounts` / `chart_of_accounts` / `科目表` 是会计的科目名录，而 `\bchart\b` 逐字命中它，
// 于是一份会计请求被判成「点名了图表、产物没兑现」——这道门是**阻断**级，它给的唯一出路是
// 去加一张没人要的图。`derive-precheck` 早就在自己那条正则前面剔掉了这个词，而门这边没有：
// 同一个词，早说的那句放行、晚拦的这道拦住。剔除搬到这里，两边就读同一份字。
// 标定：101 份 PRD 里 1 份提到它（企业内部会计管理系统），46 条请求语料 0 条。方向只减不增。
const ACCOUNTING_CHART_TERM = /\bcharts?[-_ ]?of[-_ ]?accounts?\b|科目表/giu;

export function surfaceKindsNamed(text, { singleRecord = false } = {}) {
  const prose = withoutRoutePaths(String(text ?? '').replace(ACCOUNTING_CHART_TERM, ' '));
  return SURFACE_WORDS
    .filter(([, kind]) => singleRecord || !SINGLE_RECORD_KINDS.has(kind))
    .filter(([pattern]) => pattern.test(prose))
    .map(([, kind]) => kind);
}

const readJson = file => readFile(file, 'utf8').then(JSON.parse).catch(() => null);

/**
 * `{ named, unfulfilled, kindsShipped, findings }` for one scaffolded root, or `null` when
 * the two files this reads are not both there.
 */
export async function surfaceKindReport(appRoot) {
  const [coverage, definition] = await Promise.all([
    readJson(path.join(appRoot, 'industry/requirement-coverage.json')),
    readJson(path.join(appRoot, 'industry/final-app-definition.json')),
  ]);
  if (!coverage || !definition) return null;
  const app = definition.app ?? definition;
  // The contract, not one entity out of it. `canonicalKindFor`'s second argument is what
  // `supportsKind` asks whether the intent can be met — it reads `entities` *and*
  // `stateMachines` — so handing it a single entity object made every Chart, Gallery and
  // Attachments View resolve as if the contract could answer neither, and this report then
  // named a page 「未兑现」 that the renderer had drawn exactly as asked.
  const kindOf = new Map((app.views ?? []).map(view =>
    [view.id, canonicalKindFor(view, definition) ?? 'List']));
  // Read before the loop below, not after it: a requirement's binding and the product's
  // inventory are two different facts, and only the second one is this gate's question.
  const shipped = new Set(kindOf.values());
  const findings = [];
  // Which kinds the extracted requirements already spoke for, fulfilled or not, so the
  // prompt pass below does not count the same ask a second time.
  const kindsNamedByRequirements = new Set();
  let named = 0;
  for (const requirement of coverage.requirements ?? []) {
    // Only what the *request* names. `source: 'industry'` is the pipeline writing sentences
    // about itself — `Retain the selected industry capability <pack-view-id>.` — and this
    // gate's whole premise, stated at the top of this file, is that the requirement text
    // names the kind out loud because a person wrote it that way.
    //
    // It does not, there. The kind word is matched inside a machine-generated *view id*:
    // `airport-ground-handling--enterprise--process-timeline` contains `timeline`, so two of
    // those lines counted as two requirements asking for a Timeline. Worse, both pointed at
    // a view `scaffold` deliberately drops — the pack's `--enterprise--` capability
    // showcases, "read-only pages over an entity chosen by convenience, which the pack
    // itself gives no way to reach", none of which is navigated in any of the 416 packs. So
    // one stage removed the page on purpose and this one failed the product for not having
    // it, with a `next` telling the reader to author it back.
    //
    // Calibrated over the 115 scaffolded roots on disk: 567 requirements name a surface
    // kind, 47 of them carry `source: 'industry'`, and **all 47 are that one template
    // sentence** — no `industry` requirement names a kind in prose. Cutting on the source
    // rather than on the sentence because the source is the fact; the sentence is one
    // spelling of it and the next one would slip through.
    if ((requirement?.source ?? 'user') === 'industry') continue;
    const wanted = surfaceKindsNamed(requirement?.text);
    if (wanted.length === 0) continue;
    named++;
    for (const kind of wanted) kindsNamedByRequirements.add(kind);
    const bound = (requirement.contractKeys ?? [])
      .filter(key => key.startsWith('view:'))
      .map(key => kindOf.get(key.slice('view:'.length)))
      .filter(Boolean);
    if (wanted.some(kind => bound.includes(kind))) continue;
    // `contractKeys` are written once, by the requirement extractor, at scaffold time. A
    // View added afterwards by `nocode extend` is in the contract and in no requirement's
    // key list, so this binding check can never be satisfied by the one repair the gate's
    // own `next` prescribes — and that `next` says outright what is being asked here:
    // 「这道门问的是「产品里有没有这种页面」，不是「这一页是不是这种形态」」. The binding
    // check asks the second question.
    //
    // Measured on a derived HR run: the request named a Kanban four times, `extend` added a
    // KanbanBoard and a Dashboard, the render came back `{List:12, Board:1, Dashboard:1}`,
    // and this gate still failed — its own detail line reading 「产物含有的种类：Board、
    // Dashboard、List——一处都没有」. The run answered it by hand-editing
    // `requirement-coverage.json`'s `contractKeys` until the gate went green, which is the
    // gate's evidence file being rewritten to satisfy the gate.
    //
    // The prompt pass below already asks exactly this coarse question for a kind no
    // requirement spoke for. Asking it here too is that rule reaching the other half of its
    // own input rather than a second rule.
    if (wanted.some(kind => shipped.has(kind))) continue;
    findings.push({
      requirement: String(requirement.text ?? '').slice(0, 90),
      asksFor: wanted,
      boundTo: [...new Set(bound)],
    });
  }
  // …and the request itself, which is the thing this gate is named after and was not
  // reading. `requirement-coverage.json` holds what the requirement *extractor* made of the
  // prompt, and the extractor drops clauses: the measured case is
  // 「机场地勤保障调度系统：航班保障任务看板，任务有状态流转，需要班组、机位、航班号、计划
  // 时间等字段。」, which reached this gate as the single requirement 「需要班组、机位、航班号、
  // 计划时间等字段」 — the head clause, and the only 看板 in the sentence, gone. So the one
  // product in this pair that really did ask for a board was invisible here, and the only
  // thing lighting the gate up was the boilerplate cut above.
  //
  // A kind named in the prompt has no `contractKeys` to check a binding against, so it is
  // asked the coarser question — and it is the question this gate's own `next` says it asks:
  // 「这道门问的是『产品里有没有这种页面』」. A product that ships no view of that kind at all
  // is the finding; which view answers for it is not this gate's business.
  //
  // `path.dirname(appRoot)` is the run root, the same place `open-shell.mjs` looks for
  // `forge/`. Absent (a root scaffolded before this file was written, an app handed over on
  // its own) it simply contributes nothing.
  const prompt = await readFile(path.join(path.dirname(appRoot), 'forge/user-prompt.md'), 'utf8')
    .catch(() => '');
  for (const kind of new Set(surfaceKindsNamed(prompt))) {
    // Counted whether or not it is fulfilled — `named` is how many surface kinds the request
    // asked for, and a gate reporting 「请求没有点名任何页面形态」 over a prompt that says
    // 看板 is wrong about the request even when it is right about the product.
    //
    // Not double-counted: a kind some requirement above already spoke for is the same ask
    // said twice, and there it carries the sentence that made it.
    if (findings.some(finding => finding.asksFor.includes(kind))) continue;
    if (kindsNamedByRequirements.has(kind)) continue;
    named++;
    if (shipped.has(kind)) continue;
    findings.push({ requirement: '（请求原文）', asksFor: [kind], boundTo: [] });
  }
  return {
    named,
    unfulfilled: findings.length,
    kindsShipped: [...shipped].sort(),
    findings,
  };
}

export async function surfaceKindGate(appRoot) {
  const report = await surfaceKindReport(appRoot);
  if (!report) {
    return { gate: 'surface-kind', status: 'skip', detail: '没有 requirement-coverage.json 或 final-app-definition.json，无法核对' };
  }
  if (report.named === 0) {
    return { gate: 'surface-kind', status: 'pass', detail: '请求没有点名任何页面形态' };
  }
  const { named, unfulfilled, kindsShipped, findings } = report;
  const detail = `请求点名了 ${named} 处页面形态，产物兑现 ${named - unfulfilled} 处；`
    + `产物含有的种类：${kindsShipped.join('、')}`;
  const listed = findings.slice(0, 5).map(finding =>
    `「${finding.requirement}」要 ${finding.asksFor.join('/')}，绑定的视图是 `
    + `${finding.boundTo.length ? finding.boundTo.join('、') : '（没有视图）'}`);
  // 一处都没兑现，才挡路。部分兑现的产物确实在造仪表盘和看板，点名它漏掉的那几处有用，
  // 为此拒绝整个产品没用——语料标定见文件头。
  if (unfulfilled === named) {
    return {
      gate: 'surface-kind',
      status: 'fail',
      detail: `${detail}——一处都没有`,
      problems: [
        `${named} 条需求点名了 ${[...new Set(findings.flatMap(f => f.asksFor))].join('、')}，`
        + `每一条都绑到了别的形态的视图上，所以 requirement-coverage 判它们 accepted。`,
        ...listed,
      ],
      next: '这些页面 ViewRenderer 都画得出来。用 `nocode extend <root> --stdin` 给它们各加一个 '
        + '`views` 条目（`type: "Dashboard" | "KanbanBoard" | "CalendarView" | "ChartView"`，'
        + '带上它要汇总的 entity），然后直接 `nocode verify` —— `extend` 自己已经重跑过渲染，'
        + '新视图已经路由好也画好了。**不要在 `extend` 之后跑 `scaffold`**：它会以 '
        + 'RUN_IN_PROGRESS 挡住你，而 `--restart` 是从 local pack 重建的，`extend` 的增量只写在 '
        + 'generated-app 的合同里、不在包里，于是刚加的视图会一并消失。实测：extend 后 14 个视图，'
        + '`scaffold --restart` 之后剩 12 个，那次运行为此绕了两轮 restart 才改用 `redomain`。'
        + '要让这些视图经得起以后的 rescaffold，就把它们写进 derive 载荷走 `nocode redomain`。'
        + '不要把已经画对的视图改成别的形态来过门：这道门问的是「产品里有没有这种页面」，'
        + '不是「这一页是不是这种形态」，改掉一个正确的 Dashboard 只会让门变绿、产品变坏。',
    };
  }
  return {
    gate: 'surface-kind',
    status: 'pass',
    detail: unfulfilled === 0 ? `${detail}——全部兑现` : `${detail}；${unfulfilled} 处没兑现`,
    ...(unfulfilled > 0 ? { problems: listed } : {}),
  };
}
