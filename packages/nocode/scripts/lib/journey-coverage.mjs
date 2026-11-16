// 「声明够不够」——第一次有人问的那一半。
//
// ## 为什么这个模块存在
//
// 到 R17 为止仓库里的每一道门检查的都是声明**自不自洽**:`structural-declaration` 问
// 「这个 `status` 有取值和转移图、为什么没有 `category`」,`request-fields` 问「请求里点名的
// 字段 payload 丢了几个」,`derive-precheck` 问「这条命令要去的状态机到不了」。全部都以
// 「作者写了一句话」为前提,然后检查那句话对不对。
//
// 于是「作者写错」被修到了零,「作者根本没写」一条都没碰。最硬的那个数字是
// `light-web-b-plus-c-03`:一个「扫码 → 逝者纪念页 → 献花点烛」的公共纪念馆,产出的 payload
// 有 10 个视图,`type` 里一个 `EntityDetail` 都没有,`Entity1`(逝者)只有一条
// `entity1-list`。产物 `App.tsx` 11 条路由全是 `/entityN-list` 形态,
// `/memorial/joao-batista-da-silva` 的正文与 `/zzz-nope` **逐字节同长 398 字节**、
// `has404: true`。`D1.1`–`D1.10` 十条全 0。
//
// **而没有任何一道门觉得这有问题** —— payload 里压根没声明这个 view,无声明即无冲突。
// 一个没有公共详情页的公共纪念馆是不能工作的,而它安静地通过了全部十几道门。
//
// 这个模块只做**识别**:从请求里读出这个产品的核心用户旅程,与 `views` 求交,缺的点名。
// **它不写任何声明进 payload**(铁律 3)——授权是另一半的事。
//
// ## 判据的输入集(这个模块的全部纪律)
//
// **只读作者已经写下来的声明,不读业务词、不猜语义。** 仓库里已经有 11 个读名字的猜测器,
// 这里不长第 12 个(铁律 1)。允许读的输入逐条列在这里,是全集:
//
//   1. **§7「页面与信息架构」的页面列表。** 这是作者**逐条列出来的页面清单**,不是一段
//      需要理解的散文。四份结构化 PRD 里三份有它,而 `light-web` 的那一行
//      `- 个人纪念馆页（公共，每个逝者一个独立 URL）` 是作者自己把「一个实体一个 URL」
//      写在纸上。读它不是猜,是**读**。
//   2. **§4「端到端核心流程」的编号步骤 / 角色小标题。** 同上,作者自己分的段
//      (`**访客主流程**` / `**管理员主流程**`)。
//   3. **§2「用户、场景与交付形态」声明的角色**,经由既有权威 `prdProseRoles`。
//      这个模块不自己判「哪个 token 是一个角色」。
//   4. **payload 的 `views[].type` / `views[].entity`**,以及 `entities[].label`。
//      label 在这里只当**标识**用——把「个人纪念馆页」这个页面标题对到 `Entity1`——
//      不当证据。
//
// ## 被量过之后**拒掉**的判据(写在这里,免得下一轮有人重新发明)
//
// 1. **「每个实体都该有一个详情页」。** 417 个出厂包上这条判据报 **348 个包(83.5%)**
//    有未覆盖旅程。出厂包是人工维护的良品,一道判 83.5% 良品不合格的门,是判据太宽而不是
//    语料有病。**拒掉。**
//
// 2. **「每个有 list 视图的实体都该有一个 detail 视图」。** 同一份语料上 **310 个包
//    (74.3%)**。同样拒掉。这两条一起说明一件事:出厂语料里 **只有 115/417 = 27.6%**
//    的包有任何 `EntityDetail`/`DetailView`,「有列表就该有详情」在这一族域里根本不是共识
//    ——一张带 `CompositeView`(124 个包)或 `RecordHighlightsView` 的看板自己就是终点。
//    **所以「缺详情页」这件事本身不构成缺陷,只有当请求把它当成核心旅程写下来时才构成。**
//    判据必须由请求驱动,不能由结构驱动。这是这个模块的形状的来由。
//
// 3. **「实体带 `slug`/`qr`/`code` 这类外部键字段 ⇒ 它需要一个按键寻址的详情页」。**
//    语料上只有 10 个实体带这种字段,其中 4 个有详情页、**6 个没有——精确率 40.0%**。
//    假阳性逐个是 `DelayCode.code`(一张代码字典表)、`Warehouse.code`、`Berth.code`、
//    `Category.slug`(两个包各一次)、`Resource.slug`:`code` 在这一族域里是**业务编号**,
//    不是 URL 键。远在 95% 门槛之下,**拒掉**。这也是为什么 `keyed` 只从请求正文读
//    (`每个逝者一个独立 URL`、`形如 /memorial/...`),不从 payload 的字段名读。
//
// 4. **只读结构去判「这一页到底是谁的详情页」。** R17 已经量过:六条只读结构的歧义页面
//    tie-breaker 最高只 **47.6%**。所以 `subject` 认不出就填 `null`,宁可少认——
//    一条 `subject: null` 的旅程仍然能报「你的请求要这一页而 views 里没有」,
//    只是不点名是谁的。**结构答不了这一问,这个模块不假装它能。**
import {
  bareLabel, prdPersonaLabels, sectionByHeading, splitOutsideBrackets,
} from '../prd-prose.mjs';

// §7「页面与信息架构」。标题词汇,不是行的形状 —— 与 `EVAL_HEADING` 同一个修法。
const PAGE_SECTION_HEADING = /(页面与信息架构|页面结构|信息架构|页面列表|pages?\s+and\s+information|information\s+architecture)/iu;

// 一个页面清单行:`- 个人纪念馆页（公共，每个逝者一个独立 URL）`。
// 只认「列表记号 + 内容」,不认内容里有什么词。
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s+(.*\S)\s*$/u;

// §2「用户、场景与交付形态」。`declaredRoles` 用它补 `prdPersonaLabels` 读不到的那一段。
const USER_SECTION_HEADING = /(用户|人员|使用者|users?|personas?|audience)/iu;
// 一行角色声明:`- 公众访客：任何访问网站的访客，可搜索、查看纪念馆、提交内容。`
// 与 `prd-prose.mjs` 的 `ROLE_LINE` 同一个形状,只是这里的节是 §2。
const USER_LINE = /^[-*+]\s*(?:\*\*)?([^:：*|]{1,20}?)(?:\*\*)?\s*[:：]\s*(.+)$/u;

// §7 自己的子标题。`light-web` 的 §7 分成 `**页面列表**` 与 `**导航结构**` 两段,而
// **导航结构那一段不是页面**:`- 后台侧边可折叠菜单，包含仪表盘、逝者、照片、评论、记忆入口。`
// 是在说侧边栏有哪几个入口,把它读成一个页面会报出一条不存在的 dashboard 旅程。
//
// 判据是**作者自己的分段**,不是那一行的内容:遇到一个不含「页/page」的粗体子标题就停止收
// 页面,遇到含「页/page」的就恢复。整节没有任何粗体子标题时整节都算页面清单
// (另外两份 PRD 就是这样,它们的 §7 是一条平铺的清单)。
const SUB_HEADING = /^\s*\*\*\s*(.+?)\s*\*\*\s*$/u;
const PAGE_SUB_HEADING = /(页|pages?)/iu;

// 一个页面标题的形状词。这里读的是**作者自己写的页面类型词**——他把这一页叫做「列表页」
// 还是「详情页」是一个声明,不是一个可以从别处推出来的东西。
//
// 这张表里**没有一个业务词**。第一版曾经写过 `个人.*馆|纪念馆页` 去认 `light-web` 的那一页
// —— 那正是铁律 1 说的第 12 个猜测器:它只认得这一道题,换一份 PRD 就瞎。删掉之后那一页仍然
// 被认出来,靠的是同一行里作者自己写的 `每个逝者一个独立 URL`(见 `KEYED_PER_ENTITY`)——
// 「一个实体一个 URL」这句话本身就是「这是一个详情页」的声明,而且它是通用的。
//
// 顺序无关:按**出现位置**取最早的那一个。`逝者列表/表单页` 同时含「列表」与「表单」,
// 按表顺序会把它读成 `form`,而 `/` 分隔的多形态页面在这一族 PRD 里第一个词是主形态。
const SHAPE_WORDS = [
  ['dashboard', /(仪表盘|仪表板|dashboard)/iu],
  ['board', /(看板|kanban|board)/iu],
  ['calendar', /(日历|calendar)/iu],
  ['form', /(表单|新增|编辑|添加页|form)/iu],
  ['list', /(列表|清单|管理页|目录|list)/iu],
  ['detail', /(详情|详细|detail|profile)/iu],
];

// 「这一页按外部键寻址」的声明形状。三条,全部是作者写在纸上的话:
//   1. `每个<X>一个独立 URL` / `每个<X>一个专属页面`
//   2. `形如 \`/memorial/joao-batista-da-silva\`` —— 一条带**两段**的示例路径,
//      第二段不是 `list`/`new` 这类固定词
//   3. `自动生成唯一 Slug 和二维码` 与页面清单在同一份请求里
//
// 这三条都**不读字段名**——判据 3 已经证明字段名做这一问只有 40%。
const KEYED_PER_ENTITY = /每(?:个|一)\s*([^，,。；;（(]{1,12}?)\s*(?:都)?(?:有|对应|拥有|一个|一)\s*(?:一个)?\s*(?:独立|专属|单独|唯一)\s*(?:的)?\s*(?:URL|url|链接|地址|页面|网址)/u;
const KEYED_EXAMPLE_PATH = /[`'"（(]\s*(\/[A-Za-z0-9_-]+\/[A-Za-z0-9_%-]{2,})\s*[`'"）)]/u;

// 示例路径的第二段若是这些词,那不是一个键,是一条固定子路由。
const NOT_A_KEY_SEGMENT = /^(new|create|edit|list|index|all|search|settings?|admin|login)$/iu;

// payload 视图的 `type` → 这个模块的 `shape`。
//
// **键是 `type` 不是 `kind`**(R17 已知非缺陷:写 `kind` 会被静默忽略)。这张表是在 417 个
// 出厂包的 108 种 `type` 值上量出来的,不是想出来的:`EntityList=930`、`KanbanBoard=393`、
// `CompositeView=239`、`EntityDetail=100`、`Dashboard=89`、`CalendarView=88`。
//
// `type` 缺失时**不猜**——`prd-payload --draft` 产出的视图有 8/10 没有 `type`,而 forge
// 自己把无 `type` 的视图当 `EntityList` 编译,所以这里跟着同一个默认值,理由是「跟随既有
// 权威」而不是「像个列表」。
const VIEW_SHAPES = new Map([
  ['EntityList', 'list'],
  ['LogView', 'list'],
  ['InventoryView', 'list'],
  ['CatalogView', 'list'],
  ['GalleryView', 'list'],
  ['RelatedListView', 'list'],
  ['EntityDetail', 'detail'],
  ['DetailView', 'detail'],
  ['RecordHighlightsView', 'detail'],
  ['ProfileView', 'detail'],
  ['CompositeView', 'detail'],
  ['SplitView', 'detail'],
  ['InvoiceView', 'detail'],
  ['QuoteDocumentView', 'detail'],
  ['PrintView', 'detail'],
  ['EntityForm', 'form'],
  ['WizardView', 'form'],
  ['ImportWizardView', 'form'],
  ['BulkEditView', 'form'],
  ['SurveyView', 'form'],
  ['KanbanBoard', 'board'],
  ['DispatchBoardView', 'board'],
  ['ShiftPlannerView', 'board'],
  ['CalendarView', 'calendar'],
  ['BookingGridView', 'calendar'],
  ['BookingView', 'calendar'],
  ['ResourceScheduleWorkbenchView', 'calendar'],
  ['Dashboard', 'dashboard'],
  ['AnalyticsDashboardView', 'dashboard'],
  ['ChartView', 'dashboard'],
  ['Chart', 'dashboard'],
  ['ReportView', 'dashboard'],
  ['StatsGridView', 'dashboard'],
  ['ScorecardView', 'dashboard'],
]);

/** 一个 payload 视图的形状。`type` 缺失时跟随 forge 自己的默认值 `EntityList`。 */
export function viewShape(view) {
  const type = String(view?.type ?? '').trim();
  if (type === '') return 'list';
  return VIEW_SHAPES.get(type) ?? null;
}

/**
 * 一个页面标题里作者自己写下的形状词,取**最早出现**的那一个。
 *
 * 「最早」而不是「按表顺序」:`逝者列表/表单页` 是一个列表页(带表单),
 * 按表顺序会把它读成 `form`。
 *
 * `keyed` 为真时结论是 `detail` 而且**压过形状词**:「每个逝者一个独立 URL」这句话说的就是
 * 「一个实体一个页面」,那是 detail 的定义。这一条是这个模块认出 `light-web` 那一页的唯一
 * 途径,而它不含任何业务词 —— 换成「每个房源一个独立 URL」同样认得。
 */
function statedShape(title, keyed) {
  if (keyed) return 'detail';
  const body = String(title ?? '');
  let best = null;
  for (const [shape, pattern] of SHAPE_WORDS) {
    const at = body.search(pattern);
    if (at < 0) continue;
    if (!best || at < best.at) best = { shape, at };
  }
  return best?.shape ?? null;
}

/**
 * 这一行页面清单是否声明了「按外部键寻址」。
 *
 * 判据是**这一行自己**的那句 `每个<X>一个独立 URL`。示例路径(`形如 /memorial/...`)只当
 * **加强证据**用,不单独成立 —— 一份请求里有一条示例路径不代表 §7 的每一行都按键寻址,
 * 而 `照片管理页` 显然不是。第一版曾让示例路径独立成立,那让 §7 的七行全部变成 `keyed`。
 */
function statedKeyed(line) {
  return KEYED_PER_ENTITY.test(String(line ?? ''));
}

/**
 * 整份请求里有没有一条示例路径,它的最后一段不是固定子路由。
 *
 * 这是 `keyed` 的第二条证据,只用来**加强**已经 keyed 的那一条(写进 `evidence` 之外的
 * `why`),不用来把一条不 keyed 的旅程翻成 keyed。
 */
function examplePathKey(text) {
  const example = KEYED_EXAMPLE_PATH.exec(String(text ?? ''));
  if (!example) return null;
  const tail = example[1].split('/').filter(Boolean).at(-1) ?? '';
  return NOT_A_KEY_SEGMENT.test(tail) ? null : example[1];
}

/**
 * 一个页面标题指向 payload 里的哪个实体,认不出返回 `null`。
 *
 * label 在这里只当**标识**用。判据只有两条:
 *
 *   1. 实体 label 的裸串是页面标题的子串;
 *   2. 命中**唯一**,且按「最长命中」消解前缀族。两个互不为子串的 label 同时命中时返回
 *      `null` —— 结构答不了「这一页到底是谁的详情页」(R17 量到只读结构的歧义页面
 *      tie-breaker 最高 47.6%)。宁可少认。
 *
 * 「最长命中」消解的是前缀族而不是同义词。417 包对抗测里的 `考试排期日历` 是后一种:
 * 包里唯一的 `CalendarView` 挂在 `ExamSession`(label `考试场次`)上,而标题里只有 `考试`
 * (`Exam` 的 label)—— `场次` 一个字都没出现。**所以这个函数只能答 `Exam`,而它是错的。**
 *
 * 这一条没有被「修」成答 `ExamSession`:那要么得读 `dateField`(拿结构猜主体,正是 47.6%
 * 那条被拒的判据),要么得给 `排期`→`场次` 建一张同义词表(第 12 个猜测器)。留着它错,
 * 但让它**只错在一个不升 block 的形状上** —— `calendar` 是 warn,而这一条假阳性在
 * `detail` 上一次都没有出现(0/417)。判据答不出的那一问,由门的级别去兜,不由判据去猜。
 */
function subjectOf(title, payload) {
  const body = String(title ?? '');
  const hits = [];
  for (const entity of payload?.entities ?? []) {
    // 一个实体的每一个别名都量,取**最长的那一个命中** —— 不是第一个。`ExamSession` 的
    // 别名里 `考试场次` 比 `ExamSession` 长且都命中不了英文标题,而早退出会让这个实体只带着
    // 它的第一个别名参赛,于是 `考试` 赢了 `考试场次`。「最长命中」这条判据要求每个实体
    // 交出它自己最强的那一个别名。
    let best = null;
    for (const token of [entity?.label, bareLabel(entity?.label ?? ''), entity?.name]) {
      const needle = String(token ?? '').trim();
      if (needle.length < 2 || !body.includes(needle)) continue;
      if (!best || needle.length > best.length) best = needle;
    }
    if (best) hits.push({ name: entity.name, needle: best });
  }
  if (hits.length === 0) return null;
  // 最长的那个命中。它若把其它每一个命中都包含掉,那就不是歧义而是同一个词的不同长度。
  const longest = hits.reduce((best, hit) => (hit.needle.length > best.needle.length ? hit : best));
  const shadowed = hits.every(hit => longest.needle.includes(hit.needle));
  return shadowed ? longest.name : null;
}

/**
 * 请求里声明过的角色标签。
 *
 * `prdPersonaLabels` 是唯一权威,这个模块不自己判「什么 token 是一个角色」。选它而不是
 * `prdProseRoles` 是因为后者要求**标题**里有「角色/persona/roles」这个词,而 `light-web`
 * 把用户写在 `## 2. 用户、场景与交付形态` 下的一个 `**用户**` 粗体子段里 —— 实测
 * `prdProseRoles` 在那份请求上返回 `[]`。`prdPersonaLabels` 已经把「有表走表、没表走散文」
 * 这个二选一答完了,而它自己也读不到 `**用户**` 那一段,所以下面补一条:§2 的角色行。
 *
 * 补的那一条仍然不判语义 —— 它复用 `prdProseRoles` 自己的行形状(`- <标签>：<说明>`)和
 * 同一组人物/非人物守卫,只是把**节的选择**放宽到「用户」这个标题词。这不是第 12 个猜测器,
 * 是同一个判据换了一个入口。
 */
function declaredRoles(text) {
  const labels = [];
  const add = raw => {
    for (const part of splitOutsideBrackets(String(raw ?? ''), '/／')) {
      const outer = part.replace(/[（(].*?[）)]/gu, '').trim();
      if (outer && !labels.includes(outer)) labels.push(outer);
    }
  };
  for (const label of prdPersonaLabels(text)) add(label);
  // §2 的 `**用户**` 子段。`prdPersonaLabels` 读不到它,而 `light-web` 的 `公众访客` 只写在
  // 那里 —— 少了它,那条公共详情页旅程的 `role` 只能是 null。
  for (const raw of sectionByHeading(text, USER_SECTION_HEADING)) {
    const item = USER_LINE.exec(raw.trim());
    if (item) add(item[1].replace(/^\*+|\*+$/gu, '').trim());
  }
  return labels;
}

/**
 * 一行页面清单落在哪个角色名下,答不出返回 `null`。
 *
 * 判据只有一条,而且它是作者写的:那一行括号里点名的可见性词(`公共`/`公开`/`public`)。
 * 命中时在**已声明的角色集合里**挑那个不需要登录的(标签含 `访客/公众/visitor/guest`);
 * 挑不到、或者那一行没写可见性,就 `null`。
 *
 * **答不出就 null,不拿「第一个角色」凑。** 第一版拿 `flows[0].role ?? roles[0]` 兜底,
 * 于是 `照片管理页`(一个后台页)被标成 `访客` —— 那是一条**假的**旅程属性,而 Lane B 要
 * 拿 `role` 去决定这一页要不要挂在公开区。宁可少认(与 `subject` 同一条纪律)。
 */
function roleFor(line, roles) {
  const body = String(line ?? '');
  if (!/[（(][^）)]*(公共|公开|public)[^）)]*[）)]/u.test(body)) return null;
  return roles.find(role => /(访客|公众|游客|visitor|guest|public)/iu.test(role)) ?? null;
}

/**
 * 请求声明的核心用户旅程。
 *
 * 每一条都带 `evidence` 逐字节原文出处 —— 一条读不出出处的旅程不是一条旅程,是一个猜测。
 *
 * @param {string} prdText 请求原文
 * @param {object} payload derive payload(用来把页面标题对到实体名;认不出填 `null`)
 * @returns {{role: string|null, action: string, subject: string|null, shape: string,
 *   keyed: boolean, evidence: {section: string, line: number, quote: string}}[]}
 */
export function coreJourneys(prdText, payload) {
  const text = String(prdText ?? '');
  if (text.trim() === '') return [];
  const lines = text.split('\n');
  const roles = declaredRoles(text);
  const section = sectionByHeading(text, PAGE_SECTION_HEADING);
  const journeys = [];
  // §7 里有没有粗体子标题这件事决定了要不要按子标题分段。没有子标题的 §7 是一条平铺的
  // 页面清单(`frappe-complex-03` / `frappe-light-c-only-02` 就是),整节都算。
  const partitioned = section.some(raw => SUB_HEADING.test(raw));
  let inPages = !partitioned;

  // §7 的页面清单。这是这个模块唯一的旅程来源,因为它是唯一一处作者**逐条列出**了
  // 「这个产品有哪些页面」的地方。§4 的步骤是同一批页面的另一种写法,从它再读一遍
  // 只会把同一条旅程报两次。
  for (const raw of section) {
    const sub = SUB_HEADING.exec(raw);
    if (sub) { inPages = PAGE_SUB_HEADING.test(sub[1]); continue; }
    if (!inPages) continue;
    const item = LIST_ITEM.exec(raw);
    if (!item) continue;
    const title = item[1].trim();
    // `keyed` 先算,因为「每个 X 一个独立 URL」这句话本身就把形状定成了 detail。
    const keyed = statedKeyed(title);
    const shape = statedShape(title, keyed);
    // 作者没写这一页是什么形状,就不认。**不按标题里的业务词猜形状。**
    if (!shape) continue;
    const line = lines.indexOf(raw) + 1;
    // 示例路径是 `keyed` 的第二条证据,而 `journeyCoverage(journeys, payload)` 的签名里没有
    // 请求正文(接口形状是定死的),所以它必须在这里被折进 `evidence.quote` —— 否则下游
    // 拒绝信息里那句「按外部键寻址」就只有一半出处。折进去而不是新开一个字段,
    // 是因为接口形状**一个字段都不许改名**。
    const example = keyed ? examplePathKey(text) : null;
    journeys.push({
      role: roleFor(title, roles),
      action: title,
      subject: subjectOf(title, payload),
      shape,
      // `keyed` 只对 detail 有意义:一个列表页按什么寻址不是一件事。
      keyed: shape === 'detail' && keyed,
      evidence: {
        section: '7. 页面与信息架构',
        line,
        quote: example ? `${raw.trim()}（示例路径 \`${example}\`）` : raw.trim(),
      },
    });
  }
  return journeys;
}

/**
 * 声明的旅程与 payload 的 `views` 求交。
 *
 * @param {ReturnType<typeof coreJourneys>} journeys
 * @param {object} payload
 * @returns {{covered: {journey: object, viewName: string, why: string}[],
 *   uncovered: {journey: object, why: string, suggestedView: object}[]}}
 */
export function journeyCoverage(journeys, payload) {
  const views = Array.isArray(payload?.views) ? payload.views : [];
  const covered = [];
  const uncovered = [];
  for (const journey of Array.isArray(journeys) ? journeys : []) {
    const match = views.find(view => {
      if (viewShape(view) !== journey.shape) return false;
      // `subject` 认不出时不拿实体去比 —— 一条 `subject: null` 的旅程只问「有没有这个形状的
      // 页面」,这是它能诚实回答的全部。
      if (!journey.subject) return true;
      const entities = [view?.entity, ...(Array.isArray(view?.entities) ? view.entities : [])];
      return entities.includes(journey.subject);
    });
    if (match) {
      covered.push({
        journey,
        viewName: String(match.id ?? match.title ?? ''),
        why: `views 里 \`${match.id ?? match.title}\`（type=${match.type ?? '(缺省 EntityList)'}）`
          + `是一个 ${journey.shape}${journey.subject ? `，且挂在 ${journey.subject} 上` : ''}。`,
      });
      continue;
    }
    const shapes = views.map(view => `${view.id ?? '(无 id)'}=${viewShape(view) ?? '(未知)'}`);
    uncovered.push({
      journey,
      why: `请求 §${journey.evidence.section} 第 ${journey.evidence.line} 行声明了一个 `
        + `${journey.shape}${journey.keyed ? '（按外部键寻址）' : ''} 页面`
        + `${journey.subject ? `（主体 ${journey.subject}）` : ''}，`
        + `而 payload 的 ${views.length} 个视图里没有一个是这个形状`
        + `${journey.subject ? `并挂在 ${journey.subject} 上` : ''}：${shapes.join('、') || '（没有视图）'}。`,
      suggestedView: suggestedView(journey, views),
    });
  }
  return { covered, uncovered };
}

// payload `views[]` 的形状,给授权那一半消费。
//
// **这个函数不把它写进任何 payload**(铁律 3)。它只是把「缺的那一页长什么样」写成
// 作者可以直接抄的形状 —— 一份可执行的 fix 比一句「缺详情页」有用得多,而抄不抄是作者的事。
function suggestedView(journey, views) {
  const type = {
    list: 'EntityList', detail: 'EntityDetail', form: 'EntityForm',
    board: 'KanbanBoard', calendar: 'CalendarView', dashboard: 'Dashboard',
  }[journey.shape] ?? 'EntityList';
  const base = String(journey.subject ?? 'entity').toLowerCase();
  let id = `${base}-${journey.shape}`;
  for (let n = 2; views.some(view => view.id === id); n += 1) id = `${base}-${journey.shape}-${n}`;
  return {
    id,
    type,
    title: journey.action,
    ...(journey.subject ? { entity: journey.subject } : {}),
    // `keyed` 的那一半:按外部键寻址的详情页需要一个键列,而**那一列叫什么、从哪里来
    // 只有作者知道**。所以这里给的是一个空位加一句话,不是一个猜出来的字段名。
    ...(journey.keyed ? { routeParam: null } : {}),
  };
}

export const JOURNEY_GAP_CODE = 'NOCODE_CORE_JOURNEY_UNCOVERED';

// 逃逸开关的全名。拒绝信息里点名它,`nocode.mjs` 两处登记它(参数解析 + 转发白名单)。
export const JOURNEY_ESCAPE_FLAG = '--allow-uncovered-journey';

// **哪些形状升 block。** 这一行是这个模块里唯一的阈值,它是量出来的:
//
// 417 个出厂包、把每个包自己的视图标题当成 §7 页面清单喂回去(一个人工维护的良品,它声明的
// 页面就是它交付的页面,所以一道校准正确的门必须报 ~0),逐形状的假阳性:
//
//   形状       标题词 → 真 type 的一致率      对抗测里报出的假阳性包
//   detail     111/111 = **100.0%**          **0 / 417 = 0.0%**
//   calendar   76/77  = 98.7%                1 包(`考试排期日历`,主体歧义,见 `subjectOf`)
//   board      275/293 = 93.9%               13 包(标题写「看板」而交付成 EntityList)
//   list       22/28  = 78.6%                3 包
//   form       1/3    = 33.3%                2 包
//
// 所以只有 `detail` 升 block。这个定法照着上一轮的先例:`category` 升 block 是因为误报率
// 1%,而 `rollup`/`formula`/`colorField` 不升是因为误报率 12/15/18% 且**没有它们的域是能
// 工作的**。这里是同一把尺子的同一个结论:一张标题叫「看板」而交付成列表的页面,那个域
// 仍然能工作(93.9% 里那 6% 就是出厂语料自己在这么干);而**一个没有公共详情页的公共纪念馆
// 是不能工作的** —— `light-web-b-plus-c-03` 的 `D1.1`–`D1.10` 十条全 0 就是那个后果。
const BLOCKING_SHAPES = new Set(['detail']);

/**
 * 覆盖结果折成一条 `derivePrecheck` 的 finding,没有缺口时返回 `null`。
 *
 * 一条 finding 而不是每个缺口一条:同一份 payload 上的缺口是**同一处改动**,分开报会让
 * 作者一层一轮 `redomain`(`derive-precheck` 文件头记着那趟 35m48s 的账)。
 *
 * `severity` 由缺口里**最强的那一个形状**决定 —— 有一条 `detail` 缺口就 block,否则 warn。
 */
export function journeyGapFinding(coverage, { allowUncoveredJourney = false } = {}) {
  const uncovered = Array.isArray(coverage?.uncovered) ? coverage.uncovered : [];
  if (uncovered.length === 0) return null;
  const blocking = uncovered.filter(entry => BLOCKING_SHAPES.has(entry.journey.shape));
  // 开关放行的是**拒绝**,不是**报告**:缺口照样逐条打出来,只是不再拦住这一轮。
  // 一个把发现也一起关掉的开关会让「我加了开关」变成「我把门拆了」。
  const severity = blocking.length > 0 && !allowUncoveredJourney ? 'block' : 'warn';
  const journeys = uncovered.map(entry => ({
    role: entry.journey.role,
    action: entry.journey.action,
    subject: entry.journey.subject,
    shape: entry.journey.shape,
    keyed: entry.journey.keyed,
    evidence: entry.journey.evidence,
    why: entry.why,
    suggestedView: entry.suggestedView,
  }));
  const named = blocking.map(entry => `第 ${entry.journey.evidence.line} 行「${entry.journey.action}」`);
  return {
    severity,
    code: JOURNEY_GAP_CODE,
    detail: `请求的 §7 页面清单声明了 ${uncovered.length} 个页面，payload 的 `
      + `views[] 里没有一个是那个形状`
      + `${blocking.length > 0 ? `。其中 ${blocking.length} 个是**详情页**：${named.join('、')}` : ''}。`
      + '这不是「声明写错了」，是**声明根本没写**——所以在这之前的每一道门都通过了：'
      + '无声明即无冲突。',
    journeys,
    fix: `照 \`journeys[].suggestedView\` 往 payload 的 \`views[]\` 里各加一个视图。`
      + '键是 `type` 不是 `kind`（写 `kind` 会被静默忽略）。'
      + `请求里写了地址的，把 \`route\` 一并写成那个地址（\`"route": "/memorial"\`）——`
      + `不写的话路由是 \`/<id>\`，即 \`/deceased-detail\`，`
      + `而「形如 \`/memorial/joao-batista-da-silva\`」是逐字的验收标准。`
      + `按外部键寻址的详情页还要把 \`routeParam\` 填成那一列的字段名，并确认该实体上真的`
      + `声明了那一列——请求里写了「自动生成唯一 Slug 和二维码」不等于 payload 里有 \`slug\`。`
      + `还要把那一列声明成该实体的 \`primaryField\`：地址就是身份，两条记录共用一个 slug 时`
      + `详情页会静默只显第一条，所以 \`routeParam\` 只认 \`primaryField\`，别的一概拒绝并`
      + `退回 \`:record\`（理由印在 \`WARNING_ROUTE_PARAMS_REFUSED\` 里）。`
      + `确认这些页面**真的不需要**，用 \`${JOURNEY_ESCAPE_FLAG}\` 重跑放行。`,
    doNot: '不要把 §7 里那几行从请求里删掉来过门。请求是冻结的输入，删它等于把评测的 D1 '
      + '十条一起删掉；也不要拿一个 `EntityList` 冒充详情页——一条 `/entityN-list` 路由在'
      + '扫码进来的访客那里返回的是列表，那正是 `light-web-b-plus-c-03` 的 `has404: true`。',
    why: '实测 `light-web-b-plus-c-03`（扫码 → 逝者纪念页 → 献花点烛的公共纪念馆）：payload '
      + '10 个视图，`EntityDetail` 零个；产物 `App.tsx` 11 条路由全是 `/entityN-list` 形态，'
      + '`/memorial/joao-batista-da-silva` 的正文与 `/zzz-nope` 逐字节同长 398 字节、'
      + '`has404: true`。`D1.1`–`D1.10` 十条全 0，`D1.dimension_score = 0.092`，final `0.054`。'
      + '而在这道门之前，没有任何一道门觉得这有问题。',
  };
}

